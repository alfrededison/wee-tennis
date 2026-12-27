package dev.pingswing.app

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONException
import org.json.JSONObject
import java.net.URI
import java.net.URISyntaxException
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/** A room of the web site (online/): the site, "https://host", and the six digits of the code. */
class RoomAddress private constructor(val site: String, val code: String) {
    /** The site's name, for people. */
    val host: String get() = site.substringAfter("://")
    /** The code as the screen shows it. */
    val spoken: String get() = code.take(3) + " " + code.drop(3)

    override fun toString() = "$site/pad#$code"

    companion object {
        private val PATH = Regex("/pad(\\.html)?/?")
        private val CODE = Regex("[0-9]{6}")

        /**
         * Reads the address in a screen's QR code, https://<site>/pad#<code>. Null for any other text.
         * Without encryption only this very machine is talked to, which the tests do.
         */
        fun parse(text: String?): RoomAddress? {
            val uri = try {
                URI(text?.trim() ?: return null)
            } catch (e: URISyntaxException) {
                return null
            }
            val host = uri.host?.lowercase() ?: return null
            val scheme = uri.scheme?.lowercase()
            if (scheme != "https" && !(scheme == "http" && (host == "localhost" || host == "127.0.0.1"))) return null
            if (uri.userInfo != null || !PATH.matches(uri.path.orEmpty()) || !CODE.matches(uri.fragment.orEmpty())) return null
            return RoomAddress("$scheme://$host" + if (uri.port > 0) ":${uri.port}" else "", uri.fragment)
        }
    }
}

/**
 * The phone's place in a room of the web site, where it is one of up to two controllers of a screen that
 * is anywhere on the internet. It says what [GameServer] says to its pages, by way of the site's server,
 * and comes back by itself when the connection is lost. What goes over it: online/src/worker.js.
 *
 * Plain JVM code (no Android classes) so it can be tested on the build machine.
 *
 * @param id this phone's own secret: a connection with the same one takes over its place
 */
class RoomLink(
    private val room: RoomAddress,
    private val id: String,
    private val listener: Listener,
) : Link {
    /** Called on the link's own threads. */
    interface Listener {
        /** The connection to the room is there ([player]: 1 or 2), or it is gone (0) and being tried again. */
        fun onPlace(player: Int)

        /** The screen of the room is there, or is not. */
        fun onScreen(here: Boolean)
        fun onMessage(text: String)

        /** What a screen that is there is told before anything else. */
        fun welcome(): List<String>

        /** The room will not have this phone, for good: [why] is one of the codes below. */
        fun onRefused(why: Int)
    }

    private val client = OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).build()
    private val timer = Executors.newSingleThreadScheduledExecutor { task ->
        Thread(task, "room-link").apply { isDaemon = true }
    }

    // Guarded by this link: the socket's own threads and the timer's all come here.
    private var socket: WebSocket? = null
    private var retry: ScheduledFuture<*>? = null
    private var waitMs = FIRST_WAIT_MS
    private var player = 0
    private var stopped = false

    @Volatile private var heardAt = 0L
    /** The socket to send by: there only while the screen is. */
    @Volatile private var toScreen: WebSocket? = null

    fun start() {
        timer.scheduleWithFixedDelay(::beat, PING_MS, PING_MS, TimeUnit.MILLISECONDS)
        open()
    }

    override fun stop() {
        val last = synchronized(this) {
            stopped = true
            toScreen = null
            socket.also { socket = null }
        }
        timer.shutdownNow()
        last?.close(NORMAL, null)
        client.dispatcher.executorService.shutdown()
    }

    override fun broadcast(text: String, droppable: Boolean) {
        val to = toScreen ?: return
        if (droppable && to.queueSize() > MAX_WAITING_BYTES) return
        to.send(text)
    }

    @Synchronized
    private fun open() {
        if (stopped || socket != null) return
        val place = if (player > 0) "&slot=$player" else ""
        val request = Request.Builder()
            .url("${room.site}/ws/${room.code}?role=pad&id=$id$place")
            .header("Origin", room.site)            // the room is for the pages of its own site, and for this
            .build()
        heardAt = now()
        socket = client.newWebSocket(request, Ears())
    }

    private inner class Ears : WebSocketListener() {
        override fun onMessage(webSocket: WebSocket, text: String) {
            if (!isCurrent(webSocket)) return
            heardAt = now()
            when {
                text == "pong" -> Unit
                text.startsWith("!") -> roomSays(webSocket, text.substring(1))
                else -> listener.onMessage(text)
            }
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            webSocket.close(NORMAL, null)
            gone(webSocket, code)
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
            // An answer that is no WebSocket: too many tries, or a site that has no rooms at all.
            gone(webSocket, if (response != null && response.code in 400..499 && response.code != TOO_MANY) NO_SITE else 0)
        }
    }

    @Synchronized
    private fun isCurrent(it: WebSocket) = socket === it

    private fun roomSays(from: WebSocket, json: String) {
        val message = try {
            JSONObject(json)
        } catch (e: JSONException) {
            return
        }
        when (message.optString("t")) {
            "welcome" -> {
                val place = message.optInt("slot").takeIf { it in 1..2 } ?: return
                synchronized(this) {
                    player = place
                    waitMs = FIRST_WAIT_MS
                }
                listener.onPlace(place)
            }
            "screen" -> {
                val here = message.optBoolean("here")
                if (here) for (text in listener.welcome()) from.send(text)
                synchronized(this) { if (socket === from) toScreen = if (here) from else null }
                listener.onScreen(here)
            }
        }
    }

    private fun gone(it: WebSocket, code: Int) {
        val refused = code >= REFUSALS
        synchronized(this) {
            if (socket !== it) return
            socket = null
            toScreen = null
            if (refused) stopped = true else tryAgain()
        }
        listener.onScreen(false)
        listener.onPlace(0)
        if (refused) listener.onRefused(code)
    }

    private fun tryAgain() {
        retry?.cancel(false)
        retry = try {
            timer.schedule(::open, waitMs, TimeUnit.MILLISECONDS)
        } catch (e: RejectedExecutionException) {       // stop() got there first
            null
        }
        waitMs = (waitMs * 17 / 10).coerceAtMost(LAST_WAIT_MS)
    }

    // A network that went says nothing, not even that the connection is closed: so the room is asked.
    private fun beat() {
        val it = synchronized(this) { socket } ?: return
        if (now() - heardAt > DEAD_MS) {
            it.cancel()
            gone(it, 0)
        } else {
            it.send("ping")
        }
    }

    private fun now() = System.nanoTime() / 1_000_000

    companion object {
        /** Why a room refuses: the codes of online/src/worker.js, and one for a site that has no rooms. */
        const val REPLACED = 4000
        const val FULL = 4403
        const val NO_ROOM = 4404
        const val NO_SITE = 4900
        private const val REFUSALS = 4000

        private const val NORMAL = 1000
        private const val TOO_MANY = 429
        private const val PING_MS = 5000L
        private const val DEAD_MS = 14_000L
        private const val FIRST_WAIT_MS = 500L
        private const val LAST_WAIT_MS = 8000L
        private const val MAX_WAITING_BYTES = 2000L
    }
}
