package dev.pingswing.app

import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

class RoomLinkTest {
    // ---- the address in the QR code ----

    @Test
    fun `the address of a room is read from its QR code`() {
        val room = RoomAddress.parse(" https://Ping-Swing.example.workers.dev/pad#083162\n")!!
        assertEquals("https://ping-swing.example.workers.dev", room.site)
        assertEquals("083162", room.code)
        assertEquals("083 162", room.spoken)
        assertEquals("ping-swing.example.workers.dev", room.host)
        assertEquals(room.site, RoomAddress.parse(room.toString())!!.site)
        assertEquals("http://localhost:8787", RoomAddress.parse("http://localhost:8787/pad.html#123456")!!.site)
    }

    @Test
    fun `any other text is no room`() {
        for (text in listOf(
            null, "", "123456", "hello there", "https://site.example/", "https://site.example/pad", "https://site.example/pad#12345",
            "https://site.example/pad#1234567", "https://site.example/pad#12345x", "https://site.example/other#123456",
            "http://site.example/pad#123456", "ftp://site.example/pad#123456", "https://name@site.example/pad#123456",
            "https:///pad#123456", "mailto:pad#123456", "//site.example/pad#123456",
        )) {
            assertNull(text, RoomAddress.parse(text))
        }
    }

    // ---- the link ----

    private val server = MockWebServer()
    private val said = LinkedBlockingQueue<String>()        // what the link tells of
    private val heard = LinkedBlockingQueue<String>()       // what reaches the room
    private val sockets = LinkedBlockingQueue<WebSocket>()
    private var link: RoomLink? = null

    private fun room(vararg words: String) = MockResponse().withWebSocketUpgrade(object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
            sockets.put(webSocket)
            words.forEach { webSocket.send(it) }
        }
        override fun onMessage(webSocket: WebSocket, text: String) { heard.put(text) }
        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            heard.put("closed $code")
            webSocket.close(code, null)
        }
    })

    private fun join(): RoomLink {
        val address = RoomAddress.parse("http://localhost:${server.port}/pad#123456")!!
        return RoomLink(address, "a".repeat(32), object : RoomLink.Listener {
            override fun onPlace(player: Int) { said.put("place $player") }
            override fun onScreen(here: Boolean) { said.put("screen $here") }
            override fun onMessage(text: String) { said.put(text) }
            override fun welcome() = listOf("settings")
            override fun onRefused(why: Int) { said.put("refused $why") }
        }).also { link = it; it.start() }
    }

    private fun LinkedBlockingQueue<String>.next() = poll(5, TimeUnit.SECONDS)
    private fun nextRequest(): RecordedRequest = server.takeRequest(5, TimeUnit.SECONDS)!!

    @After
    fun close() {
        link?.stop()
        server.shutdown()
    }

    @Test
    fun `it comes in with the code, greets the screen and passes on what is said`() {
        server.enqueue(room("!{\"t\":\"welcome\",\"slot\":2}", "!{\"t\":\"screen\",\"here\":true}", "{\"t\":\"state\"}"))
        val link = join()
        val request = nextRequest()
        assertEquals("/ws/123456?role=pad&id=${"a".repeat(32)}", request.path)
        assertEquals("http://localhost:${server.port}", request.getHeader("Origin"))
        assertEquals(listOf("place 2", "screen true", "{\"t\":\"state\"}"), List(3) { said.next() })
        assertEquals("settings", heard.next())
        link.broadcast("motion", droppable = true)
        assertEquals("motion", heard.next())
        link.stop()
        assertEquals("closed 1000", heard.next())
    }

    @Test
    fun `nothing is sent while there is no screen`() {
        server.enqueue(room("!{\"t\":\"welcome\",\"slot\":1}", "!{\"t\":\"screen\",\"here\":false}"))
        val link = join()
        assertEquals("place 1", said.next())
        assertEquals("screen false", said.next())
        link.broadcast("motion", droppable = true)
        sockets.take().send("!{\"t\":\"screen\",\"here\":true}")
        assertEquals("the first it hears", "settings", heard.next())
    }

    @Test
    fun `a lost connection is made again, for the same place`() {
        server.enqueue(room("!{\"t\":\"welcome\",\"slot\":2}", "!{\"t\":\"screen\",\"here\":true}"))
        server.enqueue(MockResponse().setResponseCode(429))
        server.enqueue(room("!{\"t\":\"welcome\",\"slot\":2}"))
        join()
        nextRequest()
        assertEquals(listOf("place 2", "screen true"), List(2) { said.next() })
        sockets.take().close(1001, "quiet")
        assertEquals(listOf("screen false", "place 0"), List(2) { said.next() })
        nextRequest()
        assertTrue(nextRequest().path!!.endsWith("&slot=2"))
        assertEquals(listOf("screen false", "place 0", "place 2"), List(3) { said.next() })
    }

    @Test
    fun `a room that refuses is not asked again`() {
        server.enqueue(room())
        join()
        nextRequest()
        sockets.take().close(4404, "no such room")
        assertEquals(listOf("screen false", "place 0", "refused 4404"), List(3) { said.next() })
        assertNull(server.takeRequest(1200, TimeUnit.MILLISECONDS))
    }

    @Test
    fun `a site without rooms is told of`() {
        server.enqueue(MockResponse().setResponseCode(404))
        join()
        assertEquals("refused ${RoomLink.NO_SITE}", List(3) { said.next() }.last())
    }

    @Test
    fun `nonsense from the room is passed over`() {
        server.enqueue(room("!", "!nonsense", "![1]", "!{\"t\":\"welcome\",\"slot\":7}", "pong", "!{\"t\":\"welcome\",\"slot\":1}"))
        join()
        assertEquals("place 1", said.next())
    }
}
