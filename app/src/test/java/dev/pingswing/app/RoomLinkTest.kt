package dev.pingswing.app

import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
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
        assertFalse(room.nearby)
        for (host in listOf("192.168.1.5", "10.0.0.7", "172.16.0.1", "172.31.255.1")) {
            val phone = RoomAddress.parse("http://$host:8080/pad#123456")!!
            assertEquals("http://$host:8080", phone.site)
            assertTrue(phone.nearby)
        }
        assertEquals("http://localhost:8787", RoomAddress.parse("http://localhost:8787/pad.html#123456")!!.site)
    }

    @Test
    fun `any other text is no room`() {
        for (text in listOf(
            null, "", "123456", "hello there", "https://site.example/", "https://site.example/pad", "https://site.example/pad#12345",
            "https://site.example/pad#1234567", "https://site.example/pad#12345x", "https://site.example/other#123456",
            "http://site.example/pad#123456", "ftp://site.example/pad#123456", "https://name@site.example/pad#123456",
            "https:///pad#123456",
            // Not the home network, or no address at all.
            "http://8.8.8.8/pad#123456", "http://172.32.0.1/pad#123456", "http://192.168.1.5.evil.example/pad#123456", "http://192.168.1.999/pad#123456",
            "https://site.example:99999/pad#123456", "https://site.example:0/pad#123456", "https://${"a".repeat(64)}.example/pad#123456",
            "mailto:pad#123456", "//site.example/pad#123456",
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

    private fun join(known: Boolean = false): RoomLink {
        val address = RoomAddress.parse("http://localhost:${server.port}/pad#123456")!!
        return RoomLink(address, "a".repeat(32), object : RoomLink.Listener {
            override fun onPlace(player: Int) { said.put("place $player") }
            override fun onScreen(here: Boolean) { said.put("screen $here") }
            override fun onMessage(text: String) { said.put(text) }
            override fun welcome() = listOf("settings")
            override fun onRefused(why: Int) { said.put("refused $why") }
        }, known).also { link = it; it.start() }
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
    fun `the last second of motion waits for a link that has stalled`() {
        val stalled = CountDownLatch(1)
        server.enqueue(MockResponse().withWebSocketUpgrade(object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) { webSocket.send("!{\"t\":\"screen\",\"here\":true}") }
            override fun onMessage(webSocket: WebSocket, text: String) {
                stalled.await(20, TimeUnit.SECONDS)         // and reads nothing more meanwhile
                heard.put(text)
            }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(code, null) }
        }))
        val link = join()
        assertEquals("screen true", said.next())
        val big = "x".repeat(60_000)
        repeat(200) { link.broadcast(big) }                 // more than the network takes in
        for (i in 0 until 150) link.broadcast("m$i", droppable = true)
        stalled.countDown()
        assertEquals("settings", heard.next())
        repeat(200) { assertEquals(big, heard.next()) }
        link.broadcast("m150", droppable = true)
        for (i in 51..150) assertEquals("m$i", heard.next())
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
    fun `it does not let itself be sent on to somewhere else`() {
        val elsewhere = MockWebServer()
        elsewhere.enqueue(room("!{\"t\":\"welcome\",\"slot\":1}"))
        server.enqueue(MockResponse().setResponseCode(302).setHeader("Location", elsewhere.url("/ws/123456")))
        join()
        assertEquals("refused ${RoomLink.NO_SITE}", List(3) { said.next() }.last())
        assertEquals(0, elsewhere.requestCount)
        elsewhere.shutdown()
    }

    @Test
    fun `a room that was there is not given up for an answer from something else`() {
        server.enqueue(room("!{\"t\":\"welcome\",\"slot\":1}"))
        server.enqueue(MockResponse().setResponseCode(403))
        server.enqueue(room("!{\"t\":\"welcome\",\"slot\":1}"))
        join()
        assertEquals("place 1", said.next())
        sockets.take().close(1001, null)
        assertEquals(listOf("screen false", "place 0", "screen false", "place 0", "place 1"), List(5) { said.next() })
    }

    @Test
    fun `nor is one from before the app was opened again`() {
        server.enqueue(MockResponse().setResponseCode(403))
        server.enqueue(room("!{\"t\":\"welcome\",\"slot\":1}"))
        join(known = true)
        assertEquals(listOf("screen false", "place 0", "place 1"), List(3) { said.next() })
    }

    @Test
    fun `nonsense from the room is passed over`() {
        server.enqueue(room("!", "!nonsense", "![1]", "!{\"t\":\"welcome\",\"slot\":7}", "pong", "!{\"t\":\"welcome\",\"slot\":1}"))
        join()
        assertEquals("place 1", said.next())
    }
}
