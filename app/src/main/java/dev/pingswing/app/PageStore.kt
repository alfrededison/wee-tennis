package dev.pingswing.app

import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection.HTTP_NOT_MODIFIED
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/** The game page: all its files, and the settings it describes (tuning.json). */
internal class GamePage private constructor(
    val version: String,
    val settings: List<Tuning.Setting>,
    private val files: Map<String, ByteArray>,
) {
    fun file(path: String): ByteArray? = files[path]

    /** The page asks for more than this app can do. */
    class TooNew : Exception()

    companion object {
        /** What the app has to offer a page: see NEEDS in online/build.mjs. */
        const val LEVEL = 1
        private val VERSION = Regex("[0-9a-f]{8,64}")

        /** Reads what online/build.mjs makes (app.json). Throws whatever there is to throw if it is not that. */
        fun parse(text: String): GamePage {
            val json = JSONObject(text)
            if (json.getInt("needs") > LEVEL) throw TooNew()
            val version = json.getString("version")
            require(VERSION.matches(version)) { "bad version" }
            val files = json.getJSONObject("files")
            files.getString("index.html")
            val settings = Tuning.read(JSONArray(files.getString("tuning.json")))
            return GamePage(version, settings, files.keys().asSequence().associateWith { files.getString(it).toByteArray() })
        }
    }
}

/**
 * Gets the game page from the web site, [site], and keeps it in the file [kept], so that the games are there
 * without the internet too. The app has none of its own: what is deployed is what it serves.
 *
 * Plain JVM code (no Android classes) so it can be tested on the build machine.
 *
 * @param looked called on another thread each time the site has been asked, with or without success
 */
internal class PageStore(private val site: String, private val kept: File, private val looked: () -> Unit) {
    enum class Trouble { NO_ANSWER, APP_TOO_OLD }

    /** The latest page there is, or null while none has ever been fetched. */
    @Volatile var page: GamePage? = null
        private set
    /** What came of asking the site the last time, if not a page. */
    @Volatile var trouble: Trouble? = null
        private set

    /** The site's own mark of the page that is kept: it need not send that one again. */
    private var etag: String? = null
    private val busy = AtomicBoolean()
    private val client = OkHttpClient.Builder().callTimeout(60, TimeUnit.SECONDS)
        .followRedirects(false).followSslRedirects(false).build()

    init {
        // The file is the etag, on a line of its own, and then what the site sent.
        try {
            val text = kept.readText()
            page = GamePage.parse(text.substringAfter('\n'))
            etag = text.substringBefore('\n').ifEmpty { null }
        } catch (e: Exception) {
            // None yet, or it is of no use: it is fetched anew.
        }
    }

    /** Asks the site for a newer page, unless that is being done already. */
    fun refresh() {
        if (!busy.compareAndSet(false, true)) return
        thread(name = "game-page", isDaemon = true) {
            try {
                fetch()
            } finally {
                busy.set(false)
            }
            looked()
        }
    }

    private fun fetch() {
        trouble = try {
            val request = Request.Builder().url("$site/app.json").apply { etag?.let { header("If-None-Match", it) } }.build()
            client.newCall(request).execute().use { answer ->
                if (answer.code != HTTP_NOT_MODIFIED) {
                    if (!answer.isSuccessful) throw IOException("The site answers ${answer.code}")
                    val body = answer.body!!.source()
                    if (body.request(MAX_BYTES)) throw IOException("The page is too large")
                    val text = body.readUtf8()
                    page = GamePage.parse(text)
                    etag = answer.header("ETag")
                    keep(etag.orEmpty() + "\n" + text)
                }
            }
            null
        } catch (e: GamePage.TooNew) {
            Trouble.APP_TOO_OLD
        } catch (e: Exception) {        // no internet, or an answer that is no page: a Wi-Fi's login, say
            Trouble.NO_ANSWER
        }
    }

    /** All of it or nothing: the app may be stopped at any moment. */
    private fun keep(text: String) {
        val fresh = File(kept.path + ".new")
        try {
            fresh.writeText(text)
            if (!fresh.renameTo(kept)) fresh.delete()
        } catch (e: IOException) {
            fresh.delete()              // no room for it: it is there for as long as the app runs
        }
    }

    private companion object {
        const val MAX_BYTES = 16L * 1024 * 1024
    }
}
