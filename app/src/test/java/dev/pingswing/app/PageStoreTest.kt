package dev.pingswing.app

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

class PageStoreTest {
    @get:Rule val folder = TemporaryFolder()
    private val site = MockWebServer()
    private val looked = Semaphore(0)
    private lateinit var kept: File

    @Before
    fun setUp() {
        site.start()
        kept = File(folder.root, "page.json")
    }

    @After
    fun tearDown() = site.shutdown()

    private fun open() = PageStore(site.url("/").toString().removeSuffix("/"), kept) { looked.release() }

    private fun PageStore.look(answer: MockResponse) = apply {
        site.enqueue(answer)
        refresh()
        assertTrue("the site was not asked", looked.tryAcquire(5, TimeUnit.SECONDS))
    }

    private val tuning = """[{"key":"reachX","label":"Reach","hint":"How far","min":0.1,"max":0.5,"step":0.1,"value":0.3}]"""

    private fun app(version: String = "0123456789abcdef", needs: Int = GamePage.LEVEL, index: String = "<p>hé</p>", settings: String = tuning) =
        JSONObject().put("version", version).put("needs", needs)
            .put("files", JSONObject().put("index.html", index).put("js/a.js", "1").put("tuning.json", settings)).toString()

    private fun PageStore.index() = page?.file("index.html")?.toString(Charsets.UTF_8)

    @Test
    fun `the page comes from the site and is there again without it`() {
        val first = open()
        assertNull(first.page)
        first.look(MockResponse().setBody(app()).setHeader("ETag", "W/\"one\""))
        assertEquals("/app.json", site.takeRequest().path)
        assertNull(first.trouble)
        assertEquals("<p>hé</p>", first.index())
        assertEquals("1", first.page!!.file("js/a.js")!!.toString(Charsets.UTF_8))
        assertNull(first.page!!.file("js/b.js"))
        val reach = first.page!!.settings.single()
        assertEquals(listOf("reachX", 4, 2), listOf(reach.key, reach.steps, reach.defaultStep))

        val again = open()
        assertEquals("<p>hé</p>", again.index())
        again.look(MockResponse().setResponseCode(503))
        assertEquals(PageStore.Trouble.NO_ANSWER, again.trouble)
        assertEquals("<p>hé</p>", again.index())
    }

    @Test
    fun `the same page is not sent again and a newer one takes its place`() {
        open().look(MockResponse().setBody(app()).setHeader("ETag", "W/\"one\""))
        site.takeRequest()
        val store = open()
        val before = store.page
        store.look(MockResponse().setResponseCode(304))
        assertEquals("W/\"one\"", site.takeRequest().getHeader("If-None-Match"))
        assertTrue(store.page === before && store.trouble == null)
        store.look(MockResponse().setBody(app("fedcba9876543210", index = "new")).setHeader("ETag", "W/\"two\""))
        assertEquals("new", store.index())
        assertEquals("fedcba9876543210", open().page!!.version)
    }

    @Test
    fun `an answer that is no page changes nothing`() {
        val store = open().look(MockResponse().setBody(app()))
        val answers = listOf(
            "<html>Log in to this Wi-Fi</html>", "", "{}", app().dropLast(9), app(version = "a\"b"),
            app(settings = "[{}]"), app(settings = tuning.replace("\"step\":0.1", "\"step\":0")),
            app(settings = tuning.replace("\"max\":0.5", "\"max\":0")),
        )
        for (text in answers) {
            store.look(MockResponse().setBody(text))
            assertEquals(text, PageStore.Trouble.NO_ANSWER, store.trouble)
        }
        store.look(MockResponse().setResponseCode(302).setHeader("Location", site.url("/other")))
        assertEquals(PageStore.Trouble.NO_ANSWER, store.trouble)
        assertEquals("<p>hé</p>", store.index())
        assertEquals("<p>hé</p>", open().index())
    }

    @Test
    fun `a page for a newer app is left alone`() {
        val store = open().look(MockResponse().setBody(app(needs = GamePage.LEVEL + 1)))
        assertEquals(PageStore.Trouble.APP_TOO_OLD, store.trouble)
        assertNull(store.page)
        assertFalse(kept.exists())
    }

    @Test
    fun `what was kept and cannot be read is fetched anew`() {
        kept.writeText("W/\"one\"\n{\"version\":")
        val store = open()
        assertNull(store.page)
        store.look(MockResponse().setBody(app()))
        assertNull(site.takeRequest().getHeader("If-None-Match"))
        assertEquals("<p>hé</p>", store.index())
    }
}
