package dev.pingswing.app

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.Semaphore
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/**
 * The phone's side of the link to the TV: a tiny HTTP server that hands out the game page, and a
 * WebSocket endpoint (/ws) that streams motion to every open page and receives their messages.
 *
 * A second phone can come in, by the room code [code], which the page shows: at /ws/<code>, where it is
 * told what a room of the web site would tell it (online/src/worker.js), so that [RoomLink] does for both.
 * It is player 2. What it and the pages say to each other is passed on, with a "2" before it on the pages'
 * side; what starts with a "!" there is this server's own (see shell.js).
 *
 * Plain JVM code (no Android classes) so it can be tested on the build machine.
 *
 * @param ports tried in order until one binds
 * @param loadFile returns a web file by relative path ("index.html", "js/main.js"), or null
 */
class GameServer(
    private val ports: IntRange,
    private val code: String,
    private val loadFile: (String) -> ByteArray?,
    private val listener: Listener,
) : Link {
    /** Called on the server's own threads. */
    interface Listener {
        fun onStarted(port: Int)
        fun onFailed(error: IOException)
        fun onDisplaysChanged(count: Int)

        /** A second phone has come in, or has gone. Called in that order, and so must not wait for anything. */
        fun onGuest(here: Boolean) {}
        fun onMessage(text: String)

        /** What a page that has just connected is told before anything else. */
        fun welcome(): List<String> = emptyList()

        /** [onMessage] threw on a message; the message was dropped and the page stays connected. */
        fun onBadMessage(error: RuntimeException)
    }

    private val threads = Executors.newCachedThreadPool { task ->
        Thread(task, "game-server").apply { isDaemon = true }
    }
    private val displays = CopyOnWriteArrayList<Peer>()
    /** The second phone. Changes, as the displays do, under [room]: each has to be told of the other. */
    private var guest: Guest? = null
    private val room = Any()
    private val slots = Semaphore(MAX_CONNECTIONS)
    @Volatile private var serverSocket: ServerSocket? = null
    @Volatile private var stopped = false

    fun start() {
        threads.execute(::acceptLoop)
    }

    override fun stop() {
        stopped = true
        serverSocket?.closeQuietly()
        displays.forEach { it.close() }
        synchronized(room) { guest }?.peer?.close()
        threads.shutdownNow()
    }

    override fun broadcast(text: String, droppable: Boolean) {
        if (displays.isEmpty()) return
        val frame = WebSocketCodec.text(text)
        displays.forEach { it.send(frame, if (droppable) MINE else null) }
    }

    private fun acceptLoop() {
        val server = try {
            bind()
        } catch (e: IOException) {
            listener.onFailed(e)
            return
        }
        serverSocket = server
        if (stopped) {
            server.closeQuietly()
            return
        }
        listener.onStarted(server.localPort)
        while (!stopped) {
            val socket = try {
                server.accept()
            } catch (e: IOException) {
                if (!stopped) {              // not our own stop(): the server is gone, say so
                    server.closeQuietly()
                    listener.onFailed(e)
                }
                return
            }
            // A TV needs a handful of connections; anything beyond the cap is turned away so a
            // misbehaving device on the network cannot use up the phone's threads.
            if (!slots.tryAcquire()) {
                socket.closeQuietly()
                continue
            }
            try {
                threads.execute {
                    try {
                        handle(socket)
                    } finally {
                        slots.release()
                    }
                }
            } catch (e: RejectedExecutionException) {      // stop() ran while accepting
                slots.release()
                socket.closeQuietly()
            }
        }
    }

    private fun bind(): ServerSocket {
        var failure: IOException? = null
        for (port in ports) {
            val server = ServerSocket()
            try {
                server.reuseAddress = true
                server.bind(InetSocketAddress(port))
                return server
            } catch (e: IOException) {
                server.closeQuietly()
                failure = e
            }
        }
        throw failure ?: IOException("No port to listen on")
    }

    private fun handle(socket: Socket) {
        try {
            // Serve the home network (Wi-Fi, hotspot, adb's loopback) only: never an address the
            // phone has on the mobile network or a VPN, where anyone might reach it.
            val local = socket.localAddress
            if (!Lan.serves(local)) return
            socket.tcpNoDelay = true
            socket.soTimeout = REQUEST_TIMEOUT_MS
            val input = BufferedInputStream(socket.getInputStream())
            val deadline = System.nanoTime() + REQUEST_TIMEOUT_MS * 1_000_000L
            val request = HttpRequest.read(input, deadline) ?: return
            if (!namesThisPhone(request.headers["host"], local)) {
                respond(socket, "403 Forbidden", "text/plain", "Open the address shown on the phone".toByteArray(), true)
            } else if (request.headers["upgrade"].equals("websocket", ignoreCase = true)) {
                serveSocket(socket, input, request)
            } else {
                serveFile(socket, request)
            }
        } catch (e: IOException) {
            // The other end went away; nothing to do.
        } finally {
            socket.closeQuietly()
        }
    }

    private fun serveFile(socket: Socket, request: HttpRequest) {
        if (request.method != "GET" && request.method != "HEAD") {
            respond(socket, "405 Method Not Allowed", "text/plain", "Method not allowed".toByteArray(), true)
            return
        }
        var path = request.path.substringBefore('?').substringBefore('#')
        if (path == "/") path = "/index.html"
        if (path == "/pad") path = "/pad.html"          // as the web site has it
        val safe = path.startsWith("/") && !path.contains("..") && !path.contains('\\') && !path.contains("//")
        val body = if (safe) loadFile(path.removePrefix("/")) else null
        if (body == null) {
            respond(socket, "404 Not Found", "text/plain", "Not found".toByteArray(), true)
            return
        }
        respond(socket, "200 OK", contentType(path), body, request.method == "GET")
    }

    private fun respond(socket: Socket, status: String, type: String, body: ByteArray, sendBody: Boolean) {
        val head = "HTTP/1.1 $status\r\n" +
            "Content-Type: $type\r\n" +
            "Content-Length: ${body.size}\r\n" +
            "Cache-Control: no-store\r\n" +
            "X-Content-Type-Options: nosniff\r\n" +
            "Connection: close\r\n\r\n"
        val out = socket.getOutputStream()
        out.write(head.toByteArray(Charsets.ISO_8859_1))
        if (sendBody) out.write(body)
        out.flush()
    }

    private fun serveSocket(socket: Socket, input: InputStream, request: HttpRequest) {
        val key = request.headers["sec-websocket-key"]
        // Only the page this server handed out may listen in: a browser sends the Origin of the
        // page that opened the socket, and it has to be this server.
        val origin = request.headers["origin"]
        val sameOrigin = origin == null || origin.substringAfter("://") == request.headers["host"]
        val path = request.path.substringBefore('?')
        val guestId = if (path.startsWith("/ws/")) GUEST_ID.find(request.path.substringAfter('?', ""))?.groupValues?.get(1) else null
        if (key == null || (path != "/ws" && guestId == null) || !sameOrigin) {
            respond(socket, "403 Forbidden", "text/plain", "Forbidden".toByteArray(), true)
            return
        }
        val accept = "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Accept: ${WebSocketCodec.acceptKey(key)}\r\n\r\n"
        socket.getOutputStream().apply {
            write(accept.toByteArray(Charsets.ISO_8859_1))
            flush()
        }
        if (guestId != null) serveGuest(socket, input, path.removePrefix("/ws/"), guestId) else servePage(socket, input)
    }

    private fun servePage(socket: Socket, input: InputStream) {
        socket.soTimeout = 0        // the page only talks when something changes
        val display = open(socket) ?: return
        synchronized(room) {
            displays += display
            for (text in listener.welcome()) display.say(text)
            display.say("!{\"t\":\"room\",\"code\":\"$code\"}")
            guest?.let {
                display.say(peer(true))
                it.peer.say(screen(true))           // it has to greet this page too
            }
        }
        listener.onDisplaysChanged(displays.size)
        try {
            listen(input, display) { text ->
                // Only this server itself speaks to the guest with a "!".
                if (!text.startsWith("2")) deliver(text)
                else if (!text.startsWith("2!")) synchronized(room) { guest }?.peer?.say(text.substring(1))
            }
        } finally {
            synchronized(room) {
                displays -= display
                if (displays.isEmpty()) guest?.peer?.say(screen(false))
            }
            display.close()
            listener.onDisplaysChanged(displays.size)
        }
    }

    private fun serveGuest(socket: Socket, input: InputStream, by: String, id: String) {
        val peer = open(socket) ?: return
        val me = Guest(id, peer)
        val refusal = synchronized(room) {
            val other = guest
            when {
                by != code -> RoomLink.NO_ROOM
                other != null && other.id != id -> RoomLink.FULL
                else -> {
                    other?.peer?.close()            // the same phone, which has connected anew
                    guest = me
                    peer.say("!{\"t\":\"welcome\",\"slot\":2}")
                    peer.say(screen(displays.isNotEmpty()))
                    displays.forEach { it.say(peer(true)) }
                    listener.onGuest(true)
                    0
                }
            }
        }
        if (refusal != 0) {
            peer.send(WebSocketCodec.encode(WebSocketCodec.CLOSE, byteArrayOf((refusal shr 8).toByte(), refusal.toByte())))
            // It closes its end when it has read that. Closing this one now could lose it on the way.
            socket.soTimeout = REFUSED_MS
            try {
                listen(input, peer) {}
            } finally {
                peer.close()
            }
            return
        }
        try {
            socket.soTimeout = QUIET_MS             // it says "ping" every few seconds
            listen(input, peer) { text ->
                if (text == "ping") {
                    peer.say("pong")
                } else {
                    val frame = WebSocketCodec.text("2$text")
                    val stream = if (text.startsWith(MOTION)) THEIRS else null
                    displays.forEach { it.send(frame, stream) }
                }
            }
        } finally {
            synchronized(room) {
                if (guest === me) {                 // and not the same phone, connected anew
                    guest = null
                    displays.forEach { it.say(peer(false)) }
                    listener.onGuest(false)
                }
            }
            peer.close()
        }
    }

    private fun screen(here: Boolean) = "!{\"t\":\"screen\",\"here\":$here}"
    private fun peer(here: Boolean) = "!{\"t\":\"peer\",\"slot\":2,\"here\":$here}"

    /** Gets a socket ready to be sent to. Null if the server is stopping. */
    private fun open(socket: Socket): Peer? {
        val peer = Peer(socket)
        try {
            threads.execute(peer::writeLoop)
        } catch (e: RejectedExecutionException) {      // stop() got there first
            return null
        }
        return peer
    }

    /** Hands on the texts that come from [peer] until it closes. */
    private inline fun listen(input: InputStream, peer: Peer, onText: (String) -> Unit) {
        while (true) {
            val frame = WebSocketCodec.readFrame(input) ?: break
            when (frame.opcode) {
                WebSocketCodec.TEXT -> onText(String(frame.payload, Charsets.UTF_8))
                WebSocketCodec.PING -> peer.send(WebSocketCodec.encode(WebSocketCodec.PONG, frame.payload))
                WebSocketCodec.CLOSE -> break
            }
        }
    }

    // What a page sends is whatever is on the other end of the socket. If the listener cannot
    // cope with a message, that message is dropped and reported; it must not take the app down.
    private fun deliver(text: String) {
        try {
            listener.onMessage(text)
        } catch (e: RuntimeException) {
            listener.onBadMessage(e)
        }
    }

    private class Guest(val id: String, val peer: Peer)

    /** One open game page, or the second phone. Frames are written by its own thread so a stalled TV blocks nobody. */
    private class Peer(private val socket: Socket) {
        private val lock = ReentrantLock()
        private val ready = lock.newCondition()
        private val reliable = ArrayDeque<ByteArray>()
        private val motion = List(2) { ArrayDeque<ByteArray>() }    // of each phone
        private var open = true

        fun say(text: String) = send(WebSocketCodec.text(text))

        /** With a [stream] ([MINE] or [THEIRS]: a phone's motion) it is droppable: see [Link.broadcast]. */
        fun send(frame: ByteArray, stream: Int? = null) {
            lock.withLock {
                if (!open) return
                if (stream != null) {
                    if (motion[stream].size >= Link.MAX_MOTION) motion[stream].removeFirst()
                    motion[stream].addLast(frame)
                } else if (reliable.size < MAX_QUEUED) reliable.addLast(frame)
                ready.signal()
            }
        }

        fun writeLoop() {
            try {
                val out = socket.getOutputStream()
                while (true) {
                    val batch = lock.withLock {
                        while (open && reliable.isEmpty() && motion.all { it.isEmpty() }) ready.await()
                        if (!open) return
                        val all = ByteArrayOutputStream()
                        for (queue in listOf(reliable) + motion) {
                            queue.forEach { all.write(it, 0, it.size) }
                            queue.clear()
                        }
                        all.toByteArray()
                    }
                    out.write(batch)
                    out.flush()
                }
            } catch (e: IOException) {
                // The page closed.
            } catch (e: InterruptedException) {
                // The server is stopping.
            } finally {
                close()
            }
        }

        fun close() {
            lock.withLock {
                open = false
                ready.signalAll()
            }
            socket.closeQuietly()
        }
    }

    private class HttpRequest(val method: String, val path: String, val headers: Map<String, String>) {
        companion object {
            /**
             * Reads the request line and headers (names lower-cased). Null if it is not HTTP, or
             * has not arrived in full by [deadline] (a System.nanoTime value).
             */
            fun read(input: InputStream, deadline: Long): HttpRequest? {
                val raw = ByteArrayOutputStream()
                var matched = 0                 // how much of "\r\n\r\n" has just been seen
                while (matched < 4) {
                    if (raw.size() >= MAX_HEADER_BYTES || System.nanoTime() > deadline) return null
                    val b = input.read()
                    if (b < 0) return null
                    raw.write(b)
                    matched = when {
                        b == '\r'.code -> if (matched == 2) 3 else 1
                        b == '\n'.code && (matched == 1 || matched == 3) -> matched + 1
                        else -> 0
                    }
                }
                val lines = String(raw.toByteArray(), Charsets.ISO_8859_1).split("\r\n")
                val start = lines[0].split(' ')
                if (start.size != 3 || !start[2].startsWith("HTTP/")) return null
                val headers = HashMap<String, String>()
                for (line in lines.drop(1)) {
                    val colon = line.indexOf(':')
                    if (colon > 0) headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
                }
                return HttpRequest(start[0], start[1], headers)
            }
        }
    }

    private companion object {
        const val REQUEST_TIMEOUT_MS = 10_000
        const val MAX_HEADER_BYTES = 16 * 1024
        const val MAX_QUEUED = 256
        const val MAX_CONNECTIONS = 16
        const val QUIET_MS = 15_000
        const val REFUSED_MS = 2000
        const val MINE = 0
        const val THEIRS = 1
        const val MOTION = "{\"t\":\"m\","         // Protocol.motion
        val GUEST_ID = Regex("(?:^|&)id=([a-z0-9]{16,40})(?:&|$)")

        /**
         * Whether a request's Host header is the address the connection arrived on. A browser
         * tricked into reaching this server under another site's name (DNS rebinding) sends that
         * site's name here, and is refused; with that, the Origin check on /ws cannot be passed
         * by a page from anywhere else.
         */
        fun namesThisPhone(host: String?, local: InetAddress): Boolean {
            if (host == null) return false
            val name = if (host.startsWith("[")) {
                host.substringAfter('[').substringBefore(']')
            } else {
                host.substringBeforeLast(':', host)
            }
            return name == local.hostAddress || (local.isLoopbackAddress && name.equals("localhost", ignoreCase = true))
        }

        fun contentType(path: String): String = when (path.substringAfterLast('.', "")) {
            "html" -> "text/html; charset=utf-8"
            "css" -> "text/css; charset=utf-8"
            "js" -> "application/javascript; charset=utf-8"
            "json" -> "application/json; charset=utf-8"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "ico" -> "image/x-icon"
            else -> "application/octet-stream"
        }

        fun java.io.Closeable.closeQuietly() {
            try {
                close()
            } catch (e: IOException) {
                // Already closed, or closing failed: either way it is gone.
            }
        }
    }
}
