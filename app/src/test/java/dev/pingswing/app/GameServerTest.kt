package dev.pingswing.app

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

class GameServerTest {
    private val started = LinkedBlockingQueue<Int>()
    private val displayCounts = LinkedBlockingQueue<Int>()
    private val messages = LinkedBlockingQueue<String>()
    private val guests = LinkedBlockingQueue<Boolean>()
    private val badMessages = LinkedBlockingQueue<String>()
    @Volatile private var greeting: List<String> = emptyList()
    private val files = mapOf(
        "index.html" to "<h1>table</h1>",
        "js/main.js" to "console.log('hi')",
        "pad.html" to "get the app",
    )
    private lateinit var server: GameServer
    private var port = 0

    @Before
    fun startServer() {
        server = GameServer(0..0, "123456", { files[it]?.toByteArray() }, object : GameServer.Listener {
            override fun onStarted(port: Int) { started.put(port) }
            override fun onFailed(error: IOException) { started.put(-1) }
            override fun onDisplaysChanged(count: Int) { displayCounts.put(count) }
            override fun onGuest(here: Boolean) { guests.put(here) }
            override fun welcome(): List<String> = greeting
            override fun onMessage(text: String) {
                if (text == "boom") throw IllegalArgumentException("listener cannot handle this")
                messages.put(text)
            }
            override fun onBadMessage(error: RuntimeException) { badMessages.put(error.message.orEmpty()) }
        })
        server.start()
        port = started.poll(5, TimeUnit.SECONDS) ?: -1
        assertTrue("server did not start", port > 0)
    }

    @After
    fun stopServer() = server.stop()

    @Test
    fun servesTheGamePageAndItsFiles() {
        val index = get("/")
        assertEquals(200, index.code)
        assertEquals("<h1>table</h1>", index.body)
        assertTrue(index.type.startsWith("text/html"))

        val script = get("/js/main.js?v=2")
        assertEquals("console.log('hi')", script.body)
        assertTrue(script.type.startsWith("application/javascript"))
    }

    // ---- the second phone ----

    /** A game page: what it hears, and what it says. */
    private inner class Page : AutoCloseable {
        private val socket = Socket("127.0.0.1", port).apply { soTimeout = 5000 }
        init {
            socket.getOutputStream().write(upgrade(origin = "http://127.0.0.1:$port"))
            readHead(socket.getInputStream())
        }
        fun hear(): String {
            assertEquals(0x81, socket.getInputStream().read())
            val input = socket.getInputStream()
            val short = input.read()
            return String(input.readNBytes(if (short == 126) input.read() * 256 + input.read() else short))
        }
        fun say(text: String) = socket.getOutputStream().write(maskedText(text))
        override fun close() = socket.close()
    }

    /** The second phone's app. */
    private inner class Phone(code: String = "123456", id: String = "a".repeat(32)) : AutoCloseable {
        val said = LinkedBlockingQueue<String>()
        val link = RoomLink(RoomAddress.parse("http://127.0.0.1:$port/pad#$code")!!, id, object : RoomLink.Listener {
            override fun onPlace(player: Int) { said.put("place $player") }
            override fun onScreen(here: Boolean) { said.put("screen $here") }
            override fun onMessage(text: String) { said.put(text) }
            override fun welcome() = listOf("hello")
            override fun onRefused(why: Int) { said.put("refused $why") }
        }).also { it.start() }
        fun next(): String? = said.poll(5, TimeUnit.SECONDS)
        override fun close() = link.stop()
    }

    @Test
    fun aSecondPhoneComesInAndSpeaksWithThePage() {
        Page().use { page ->
            assertEquals(ROOM, page.hear())
            Phone().use { phone ->
                assertEquals(listOf("place 2", "screen true"), List(2) { phone.next() })
                assertEquals(PEER_HERE, page.hear())
                assertEquals("2hello", page.hear())
                assertEquals(true, guests.poll(5, TimeUnit.SECONDS))
                phone.link.broadcast("""{"t":"m","ts":1}""", droppable = true)
                assertEquals("""2{"t":"m","ts":1}""", page.hear())
                server.broadcast("mine", droppable = true)
                assertEquals("mine", page.hear())

                page.say("2!pretending to be the server")
                page.say("2for the second")
                page.say("for the first")
                assertEquals("for the second", phone.next())
                assertEquals("for the first", messages.poll(5, TimeUnit.SECONDS))

                // Another page has to be greeted too, and hears of the phone that is here.
                Page().use { other ->
                    assertEquals(listOf(ROOM, PEER_HERE, "2hello"), List(3) { other.hear() })
                }
            }
            // The first page heard that greeting as well.
            assertEquals(listOf("2hello", PEER_GONE), List(2) { page.hear() })
            assertEquals(false, guests.poll(5, TimeUnit.SECONDS))
        }
        assertNull("nothing of the second phone's was taken for this one's", messages.poll(100, TimeUnit.MILLISECONDS))
    }

    @Test
    fun theMotionOfNeitherPhonePushesOutThatOfTheOther() {
        Page().use { stalled ->
            assertEquals(ROOM, stalled.hear())
            Page().use { page ->
                assertEquals(ROOM, page.hear())
                Phone().use { phone ->
                    for (each in listOf(stalled, page)) assertEquals(listOf(PEER_HERE, "2hello"), List(2) { each.hear() })
                    // More than the network takes in for a page that does not read.
                    val big = "x".repeat(60_000)
                    repeat(200) { server.broadcast(big) }
                    for (i in 0 until 150) server.broadcast("m$i", droppable = true)
                    val theirs = List(90) { """{"t":"m","ts":$it}""" }
                    for (text in theirs) phone.link.broadcast(text, droppable = true)
                    phone.link.broadcast("end")
                    // The other page has all of it: so it has been put in line for the stalled one too.
                    while (page.hear() != "2end") Unit

                    val heard = mutableListOf<String>()
                    while ("2" + theirs.last() !in heard || "m149" !in heard) heard += stalled.hear()
                    assertEquals("the last second of it", List(100) { "m${50 + it}" }, heard.filter { it.startsWith("m") }.takeLast(100))
                    assertEquals(theirs.map { "2$it" }, heard.filter { it.startsWith("2{") })
                }
            }
        }
    }

    @Test
    fun aSecondPhoneWaitsForThePage() {
        Phone().use { phone ->
            assertEquals(listOf("place 2", "screen false"), List(2) { phone.next() })
            Page().use { page ->
                assertEquals("screen true", phone.next())
                assertEquals(listOf(ROOM, PEER_HERE, "2hello"), List(3) { page.hear() })
            }
            assertEquals("screen false", phone.next())
        }
    }

    @Test
    fun onlyOneMoreAndOnlyByTheCode() {
        Phone().use { phone ->
            assertEquals("place 2", phone.next())
            Phone(id = "b".repeat(32)).use { third ->
                assertEquals("refused ${RoomLink.FULL}", List(3) { third.next() }.last())
            }
            Phone(code = "123457").use { lost ->
                assertEquals("refused ${RoomLink.NO_ROOM}", List(3) { lost.next() }.last())
            }
            // The same phone, back after it lost the connection, has its place.
            Phone().use { again -> assertEquals("place 2", again.next()) }
        }
        assertEquals("the last word is that it has gone", false, generateSequence { guests.poll(1, TimeUnit.SECONDS) }.last())
        Phone(id = "b".repeat(32)).use { next ->
            assertEquals("place 2", List(6) { next.next() }.first { it == "place 2" || it!!.startsWith("refused") })
        }
    }

    @Test
    fun aSecondPhoneIsNotLetInFromAnotherSite() {
        val request = String(upgrade(origin = "http://evil.example")).replace("GET /ws", "GET /ws/123456?role=pad&id=${"a".repeat(32)}")
        assertEquals(403, raw(request).statusCode())
        assertEquals(403, raw(String(upgrade(origin = "http://127.0.0.1:$port")).replace("GET /ws", "GET /ws/123456?role=pad&id=short")).statusCode())
        assertEquals("get the app", get("/pad").body)
    }

    @Test
    fun refusesWhatItDoesNotHave() {
        assertEquals(404, get("/missing.html").code)
        assertEquals(404, raw("GET /../index.html HTTP/1.1\r\nHost: 127.0.0.1:$port\r\n\r\n").statusCode())
        assertEquals(405, raw("POST / HTTP/1.1\r\nHost: 127.0.0.1:$port\r\nContent-Length: 0\r\n\r\n").statusCode())
    }

    @Test
    fun answersOnlyToItsOwnAddress() {
        // DNS rebinding: another site's name made to resolve to the phone. Origin and Host agree
        // with each other, but neither is the address the connection arrived on.
        assertEquals(403, raw("GET / HTTP/1.1\r\nHost: evil.example:$port\r\n\r\n").statusCode())
        assertEquals(403, raw("GET / HTTP/1.1\r\n\r\n").statusCode())
        val rebound = String(upgrade(origin = "http://evil.example:$port")).replace("Host: 127.0.0.1:$port", "Host: evil.example:$port")
        assertEquals(403, raw(rebound).statusCode())
        assertNull(displayCounts.poll(200, TimeUnit.MILLISECONDS))
        assertEquals(200, raw("GET / HTTP/1.1\r\nHost: localhost:$port\r\n\r\n").statusCode())
    }

    @Test
    fun turnsAwayConnectionsBeyondItsLimit() {
        // Hold more sockets open than the server serves at once; the extras are closed unanswered.
        val idle = List(20) { Socket("127.0.0.1", port).apply { soTimeout = 250 } }
        try {
            Thread.sleep(300)
            val closed = idle.count {
                try {
                    it.getInputStream().read() == -1
                } catch (e: SocketTimeoutException) {
                    false               // still open: the server is waiting for its request
                } catch (e: IOException) {
                    true                // reset by the server
                }
            }
            assertEquals(4, closed)
        } finally {
            idle.forEach { it.close() }
        }
        // Once they are gone the server answers again.
        Thread.sleep(300)
        assertEquals(200, get("/").code)
    }

    @Test
    fun streamsToThePageAndHearsBack() {
        Socket("127.0.0.1", port).use { socket ->
            socket.soTimeout = 5000
            val input = socket.getInputStream()
            socket.getOutputStream().write(upgrade(origin = "http://127.0.0.1:$port"))
            val head = readHead(input)
            assertTrue(head, head.startsWith("HTTP/1.1 101"))
            // The accept value for this key is the worked example in RFC 6455.
            assertTrue(head, head.contains("Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo="))
            assertEquals(1, displayCounts.poll(5, TimeUnit.SECONDS))

            assertEquals(0x81, input.read())
            assertEquals("what a second phone can come in by", ROOM, String(input.readNBytes(input.read())))
            server.broadcast("""{"t":"cmd","c":"pause"}""")
            assertEquals(0x81, input.read())
            val length = input.read()
            assertEquals("""{"t":"cmd","c":"pause"}""", String(input.readNBytes(length)))

            socket.getOutputStream().write(maskedText("""{"t":"hit","p":0.7}"""))
            assertEquals("""{"t":"hit","p":0.7}""", messages.poll(5, TimeUnit.SECONDS))

            // A message the listener chokes on is reported and dropped; the page stays connected.
            socket.getOutputStream().write(maskedText("boom"))
            assertEquals("listener cannot handle this", badMessages.poll(5, TimeUnit.SECONDS))
            socket.getOutputStream().write(maskedText("still here"))
            assertEquals("still here", messages.poll(5, TimeUnit.SECONDS))
        }
        assertEquals(0, displayCounts.poll(5, TimeUnit.SECONDS))
    }

    @Test
    fun aPageThatConnectsIsToldTheWelcomeFirst() {
        greeting = listOf("first", "second")
        Socket("127.0.0.1", port).use { socket ->
            socket.soTimeout = 5000
            val input = socket.getInputStream()
            socket.getOutputStream().write(upgrade(origin = "http://127.0.0.1:$port"))
            assertTrue(readHead(input).startsWith("HTTP/1.1 101"))
            assertEquals(1, displayCounts.poll(5, TimeUnit.SECONDS))
            server.broadcast("third")
            for (expected in listOf("first", "second", ROOM, "third")) {
                assertEquals(0x81, input.read())
                assertEquals(expected, String(input.readNBytes(input.read())))
            }
        }
    }

    @Test
    fun motionThatPilesUpIsSentAndNotDropped() {
        Socket("127.0.0.1", port).use { socket ->
            socket.soTimeout = 5000
            val input = socket.getInputStream()
            socket.getOutputStream().write(upgrade(origin = "http://127.0.0.1:$port"))
            readHead(input)
            assertEquals(1, displayCounts.poll(5, TimeUnit.SECONDS))
            assertEquals(0x81, input.read())
            assertEquals(ROOM, String(input.readNBytes(input.read())))
            // Faster than anything can be sent, as after a stall.
            for (i in 0 until 90) server.broadcast("m$i", droppable = true)
            for (i in 0 until 90) {
                assertEquals(0x81, input.read())
                assertEquals("m$i", String(input.readNBytes(input.read())))
            }
        }
    }

    @Test
    fun aPageFromAnotherSiteCannotListenIn() {
        val reply = raw(String(upgrade(origin = "http://evil.example")))
        assertEquals(403, reply.statusCode())
        assertNull(displayCounts.poll(200, TimeUnit.MILLISECONDS))
    }

    @Test
    fun framesRoundTripAtEveryLengthEncoding() {
        for (size in listOf(0, 125, 126, WebSocketCodec.MAX_PAYLOAD, WebSocketCodec.MAX_PAYLOAD + 1, 65536)) {
            val payload = ByteArray(size) { (it * 7).toByte() }
            val encoded = WebSocketCodec.encode(WebSocketCodec.TEXT, payload)
            // Turn the server-style frame into a client-style (masked) one and read it back.
            val headerSize = encoded.size - size
            val mask = byteArrayOf(1, 2, 3, 4)
            val masked = encoded.copyOfRange(0, headerSize).also { it[1] = (it[1].toInt() or 0x80).toByte() } +
                mask + ByteArray(size) { (payload[it].toInt() xor mask[it and 3].toInt()).toByte() }
            val frame = WebSocketCodec.readFrame(ByteArrayInputStream(masked))
            if (size > WebSocketCodec.MAX_PAYLOAD) {
                assertNull("oversized frames are refused", frame)
            } else {
                assertNotNull(frame)
                assertArrayEquals(payload, frame!!.payload)
            }
        }
    }

    @Test
    fun unmaskedClientFramesAreRefused() {
        assertNull(WebSocketCodec.readFrame(ByteArrayInputStream(WebSocketCodec.text("hello"))))
    }

    private companion object {
        const val ROOM = """!{"t":"room","code":"123456"}"""
        const val PEER_HERE = """!{"t":"peer","slot":2,"here":true}"""
        const val PEER_GONE = """!{"t":"peer","slot":2,"here":false}"""
    }

    private class Reply(val code: Int, val type: String, val body: String)

    private fun get(path: String): Reply {
        val connection = URL("http://127.0.0.1:$port$path").openConnection() as HttpURLConnection
        connection.connectTimeout = 5000
        connection.readTimeout = 5000
        val code = connection.responseCode
        val body = (if (code < 400) connection.inputStream else connection.errorStream).readBytes()
        return Reply(code, connection.contentType.orEmpty(), String(body))
    }

    private fun raw(request: String): String = Socket("127.0.0.1", port).use { socket ->
        socket.soTimeout = 5000
        socket.getOutputStream().write(request.toByteArray())
        String(socket.getInputStream().readBytes())
    }

    private fun String.statusCode(): Int = substringAfter(' ').substringBefore(' ').toInt()

    private fun upgrade(origin: String): ByteArray = (
        "GET /ws HTTP/1.1\r\n" +
            "Host: 127.0.0.1:$port\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Origin: $origin\r\n" +
            "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n" +
            "Sec-WebSocket-Version: 13\r\n\r\n"
        ).toByteArray()

    private fun readHead(input: InputStream): String {
        val head = StringBuilder()
        while (!head.endsWith("\r\n\r\n")) {
            val b = input.read()
            if (b < 0) break
            head.append(b.toChar())
        }
        return head.toString()
    }

    private fun maskedText(text: String): ByteArray {
        val payload = text.toByteArray()
        val mask = byteArrayOf(9, 8, 7, 6)
        return byteArrayOf(0x81.toByte(), (0x80 or payload.size).toByte()) + mask +
            ByteArray(payload.size) { (payload[it].toInt() xor mask[it and 3].toInt()).toByte() }
    }
}
