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
 * Plain JVM code (no Android classes) so it can be tested on the build machine.
 *
 * @param ports tried in order until one binds
 * @param loadFile returns a web file by relative path ("index.html", "js/main.js"), or null
 */
class GameServer(
    private val ports: IntRange,
    private val loadFile: (String) -> ByteArray?,
    private val listener: Listener,
) : Link {
    /** Called on the server's own threads. */
    interface Listener {
        fun onStarted(port: Int)
        fun onFailed(error: IOException)
        fun onDisplaysChanged(count: Int)
        fun onMessage(text: String)

        /** What a page that has just connected is told before anything else. */
        fun welcome(): List<String> = emptyList()

        /** [onMessage] threw on a message; the message was dropped and the page stays connected. */
        fun onBadMessage(error: RuntimeException)
    }

    private val threads = Executors.newCachedThreadPool { task ->
        Thread(task, "game-server").apply { isDaemon = true }
    }
    private val displays = CopyOnWriteArrayList<Display>()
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
        threads.shutdownNow()
    }

    /**
     * Sends a text message to every connected page. Of the [droppable] messages (motion) only the
     * last second's wait for a link that has stalled, and then go out together: a jump is a quarter
     * of a second of samples, and is not seen in the first and the last of them.
     */
    override fun broadcast(text: String, droppable: Boolean) {
        if (displays.isEmpty()) return
        val frame = WebSocketCodec.text(text)
        displays.forEach { it.send(frame, droppable) }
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
        if (key == null || request.path.substringBefore('?') != "/ws" || !sameOrigin) {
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
        socket.soTimeout = 0        // the page only talks when something changes

        val display = Display(socket)
        try {
            threads.execute(display::writeLoop)
        } catch (e: RejectedExecutionException) {      // stop() got there first
            return
        }
        displays += display
        for (text in listener.welcome()) display.send(WebSocketCodec.text(text), false)
        listener.onDisplaysChanged(displays.size)
        try {
            while (true) {
                val frame = WebSocketCodec.readFrame(input) ?: break
                when (frame.opcode) {
                    WebSocketCodec.TEXT -> deliver(String(frame.payload, Charsets.UTF_8))
                    WebSocketCodec.PING -> display.send(WebSocketCodec.encode(WebSocketCodec.PONG, frame.payload), false)
                    WebSocketCodec.CLOSE -> break
                }
            }
        } finally {
            displays -= display
            display.close()
            listener.onDisplaysChanged(displays.size)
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

    /** One open game page. Frames are written by its own thread so a stalled TV blocks nobody. */
    private class Display(private val socket: Socket) {
        private val lock = ReentrantLock()
        private val ready = lock.newCondition()
        private val reliable = ArrayDeque<ByteArray>()
        private val motion = ArrayDeque<ByteArray>()
        private var open = true

        fun send(frame: ByteArray, droppable: Boolean) {
            lock.withLock {
                if (!open) return
                if (droppable) {
                    if (motion.size >= MAX_MOTION) motion.removeFirst()
                    motion.addLast(frame)
                } else if (reliable.size < MAX_QUEUED) reliable.addLast(frame)
                ready.signal()
            }
        }

        fun writeLoop() {
            try {
                val out = socket.getOutputStream()
                while (true) {
                    val batch = lock.withLock {
                        while (open && reliable.isEmpty() && motion.isEmpty()) ready.await()
                        if (!open) return
                        val all = ByteArrayOutputStream()
                        for (queue in listOf(reliable, motion)) {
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
        const val MAX_MOTION = 100          // samples: a second of them
        const val MAX_CONNECTIONS = 16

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
