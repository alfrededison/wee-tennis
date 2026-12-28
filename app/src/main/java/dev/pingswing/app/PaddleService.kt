package dev.pingswing.app

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.SecureRandom
import java.util.Locale
import java.util.UUID
import kotlin.math.atan2
import kotlin.math.sqrt

/**
 * The paddle itself: streams the phone's motion to the TV, and buzzes when the paddle meets the ball. It
 * does so in one of two modes, once the player has chosen: it serves the game page to the TV itself
 * ([standalone]), or goes into a room ([join]), of the web site or of another phone nearby, whose screen
 * has the page from there. It is a foreground service so that all of this carries on with the phone's
 * screen off; [MainActivity] is only its face.
 */
class PaddleService : Service() {

    inner class Local : Binder() {
        val service: PaddleService get() = this@PaddleService
    }

    /** One of the games the TV has to offer. */
    class GameEntry(val id: String, val title: String)

    /** What the TV says of the game that is on. The texts are the page's own, cut to a sane length. */
    class GameState(
        /** The id of the game that is on, "menu" for the list of them, or null before the TV has said. */
        val game: String? = null,
        val phase: String = "idle",
        val you: Int = 0,
        val bot: Int = 0,
        val server: String = "player",
        /** "easy", "normal" or "hard"; empty where there are no levels. */
        val level: String = "",
        val paused: Boolean = false,
        val winner: String? = null,
        /** An arcade game: its name, its score and a line to go under it, and how it is played. */
        val title: String = "",
        val score: String = "",
        val sub: String = "",
        val hint: String = "",
        /** What the action button does there ("Fire"), or empty: no button. */
        val action: String = "",
        /** The game has a use for two more buttons, left and right. */
        val sides: Boolean = false,
        /** A round is on that is played by swinging or shaking the phone: see [SwingGuard]. */
        val grip: Boolean = false,
        /** The calibration position the TV is waiting for (0 and up), or -1 when not calibrating. */
        val calStep: Int = -1,
        /** The range test spot the TV is waiting for (0 and up), or -1 when not testing. */
        val testStep: Int = -1,
        /** Table tennis against another person: what the page calls them. Empty against the bot. */
        val rival: String = "",
        /** Another player is at a game for one, and this phone only looks on. */
        val watching: Boolean = false,
    ) {
        /** Table tennis, or a page from before there were other games. */
        val isTennis: Boolean get() = game == null || game == TENNIS
    }

    /**
     * Knows when the phone was last swung or shaken. A hand that does that with the phone in it may
     * well touch the screen, and means no button by it.
     */
    internal class SwingGuard {
        @Volatile private var swungAt = Long.MIN_VALUE

        /** A motion sample, [now] in milliseconds. */
        fun sample(gyro: FloatArray?, accel: FloatArray?, now: Long) {
            if (size(gyro) > SWUNG_TURN || size(accel) > SWUNG_PUSH) swungAt = now
        }

        /** Whether it was swung after [time], or less than [SETTLES_MS] before it. */
        fun swungSince(time: Long): Boolean = swungAt != Long.MIN_VALUE && swungAt > time - SETTLES_MS

        private fun size(v: FloatArray?): Float = if (v == null) 0f else sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])

        private companion object {
            // Pressing a button, and carrying the phone about with a step to the side, turned a
            // player's phone by up to 1.8 rad/s and pushed it by 6 m/s^2. A throw in Bowling has
            // 10 and 50 and more, a shake in Splash Run 9 m/s^2 at the least.
            const val SWUNG_TURN = 3f
            const val SWUNG_PUSH = 8f
            const val SETTLES_MS = 200L
        }
    }

    private val guard = SwingGuard()
    private val binder = Local()
    private val main = Handler(Looper.getMainLooper())
    private lateinit var sensors: MotionSensors
    private lateinit var vibrator: Vibrator
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    /** To the pages of this phone's own server, or to a room. Null until the player has chosen one of them. */
    @Volatile private var link: Link? = null
    /** Counts the links there have been: what an earlier one still has to say is of no interest. */
    @Volatile private var linkNumber = 0
    @Volatile private var latest: MotionSensors.Sample? = null
    /** Where the phone pointed when Recenter was pressed; the page turns the paddle by this. */
    @Volatile private var heading: Float? = null

    /** The player's calibration ([Calibration.canonical]'s JSON), or null. Written on the main thread. */
    @Volatile var calibration: String? = null
        private set

    /** When the player last did something: left the controller screen, or hit the ball. */
    @Volatile private var lastPlayAt = 0L

    // Everything below: main thread only.
    private var alive = false
    private var watched = false          // the controller screen is showing
    private var noDisplaySince = 0L      // since when no TV has been connected
    @Volatile internal lateinit var tuning: Tuning
        private set
    private lateinit var pages: PageStore
    /** The page as the TV has it: a newer one is for when it loads the page the next time. */
    @Volatile private var serving: GamePage? = null
    var port = 0
        private set
    var serverError = false
        private set
    var displays = 0
        private set
    var game = GameState()
        private set
    /** A second phone has come in to the page that this one serves. */
    var guest = false
        private set
    /**
     * Until when a calibration that the player has asked for may be made (elapsedRealtime): a while after
     * the last sign of it. The link may well go and come back meanwhile, and the TV carries on.
     */
    private var calibrationUntil = 0L
    /** Until when this app's scanner may be what covers the controller screen (elapsedRealtime). */
    private var scanningUntil = 0L
    /** The player has chosen a mode, and the phone is a controller. */
    val inMode: Boolean get() = link != null
    /** There are no games to serve yet: they are being fetched from the web site. */
    val pageMissing: Boolean get() = pages.page == null
    /** Why that has not worked so far, or null. */
    internal val pageTrouble: PageStore.Trouble? get() = pages.trouble
    /** The room this phone is in, or null: then it serves the page itself, if it is [inMode] at all. */
    var room: RoomAddress? = null
        private set
    /** Which player it is there, 1 or 2; 0 while the room is not connected. With its own page it is the first. */
    var player = 0
        private set
    /** Why the last room was left without the player's doing (a string), until [takeRoomComplaint]. */
    private var roomComplaint: Int? = null
    /** The games of the TV that is connected, as it listed them. */
    var games: List<GameEntry> = emptyList()
        private set
    val aimed: Boolean get() = heading != null
    val sensorsAvailable: Boolean get() = sensors.available

    /** Called on the main thread whenever something the screen shows has changed. */
    var onChange: (() -> Unit)? = null
    /** Called when the notification's Stop is pressed while the screen is showing. */
    var onStopRequested: (() -> Unit)? = null

    // With the controller screen not showing, stop holding the phone awake once nobody is
    // playing: no TV connected for a while, or the ball not hit for a long while (a TV page left
    // open keeps the connection, and a phone in a pocket keeps moving, so neither says "playing").
    private val idleCheck = object : Runnable {
        override fun run() {
            val now = SystemClock.elapsedRealtime()
            if (watched || displays > 0) noDisplaySince = now
            if (!watched && (now - noDisplaySince >= NO_DISPLAY_STOP_MS || now - lastPlayAt >= NO_PLAY_STOP_MS)) {
                stopSelf()
                return
            }
            main.postDelayed(this, IDLE_CHECK_MS)
        }
    }

    // The screen going off stops the controller screen exactly as leaving the app does. What
    // tells them apart: the player has left when the phone is on and unlocked and the controller
    // screen is still not showing. Looked at shortly after the screen stops showing, and again
    // whenever the phone is woken or unlocked.
    private val leftCheck = Runnable {
        val scanning = scanningUntil - SystemClock.elapsedRealtime()
        if (!watched && scanning > 0) {
            checkIfLeftSoon(scanning)
            return@Runnable
        }
        val unlocked = !getSystemService(KeyguardManager::class.java).isKeyguardLocked
        if (!watched && unlocked && getSystemService(PowerManager::class.java).isInteractive) stopSelf()
    }
    private val getPage = Runnable { pages.refresh() }
    private val wokenOrUnlocked = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = checkIfLeftSoon(LEFT_CHECK_MS)
    }

    private fun checkIfLeftSoon(delayMs: Long) {
        main.removeCallbacks(leftCheck)
        main.postDelayed(leftCheck, delayMs)
    }

    override fun onCreate() {
        super.onCreate()
        alive = true
        noDisplaySince = SystemClock.elapsedRealtime()
        lastPlayAt = noDisplaySince
        pages = PageStore(getString(R.string.room_site), File(filesDir, "page.json")) { main.post(::onPageLooked) }
        tuning = Tuning(this, pages.page?.settings.orEmpty())
        calibration = calibrationPrefs().getString(CALIBRATION_KEY, null)
        vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getSystemService(VibratorManager::class.java).defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(Vibrator::class.java)
        }
        sensors = MotionSensors(this) { sample ->
            latest = sample
            guard.sample(sample.gyro, sample.accel, SystemClock.uptimeMillis())
            link?.broadcast(Protocol.motion(sample, heading), droppable = true)
        }
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.notification_channel), NotificationManager.IMPORTANCE_LOW)
        )
        stayAwake()
        // The app was left in the middle of things, just now: that is where it goes back to. Otherwise
        // it is for the player to choose.
        val kept = modePrefs()
        val recent = System.currentTimeMillis() - kept.getLong(LEFT_AT_KEY, 0) in 0..MODE_KEPT_MS
        val mode = if (recent) kept.getString(MODE_KEY, null) else null
        val address = RoomAddress.parse(mode)
        when {
            address != null -> enter(address, kept.getString(ROOM_ID_KEY, null) ?: newRoomId(), known = true)
            mode == STANDALONE -> startServer()
        }
        pages.refresh()
        sensors.start()
        main.postDelayed(idleCheck, IDLE_CHECK_MS)
        val events = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // Exported, because "unlocked" is announced by the lock screen, which is not the
            // system proper. Both are broadcasts only the platform may send, so nobody can fake them.
            registerReceiver(wokenOrUnlocked, events, Context.RECEIVER_EXPORTED)
        } else {
            registerReceiver(wokenOrUnlocked, events)
        }
        // In case the screen that started this never gets as far as saying it is showing.
        checkIfLeftSoon(FIRST_LEFT_CHECK_MS)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            // With the screen showing, stopping means closing it; it stops the service on its way out.
            onStopRequested?.invoke() ?: stopSelf()
            return START_NOT_STICKY
        }
        goForeground()
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onDestroy() {
        alive = false
        main.removeCallbacks(idleCheck)
        main.removeCallbacks(leftCheck)
        main.removeCallbacks(getPage)
        unregisterReceiver(wokenOrUnlocked)
        sensors.stop()
        if (inMode) modePrefs().edit().putLong(LEFT_AT_KEY, System.currentTimeMillis()).apply()
        link?.stop()
        link = null
        wakeLock?.let { if (it.isHeld) it.release() }
        wifiLock?.let { if (it.isHeld) it.release() }
        super.onDestroy()
    }

    /** Tells the service whether the controller screen is showing. */
    fun setWatched(showing: Boolean) {
        watched = showing
        lastPlayAt = SystemClock.elapsedRealtime()
        if (showing) scanningUntil = 0
        if (showing) main.removeCallbacks(leftCheck) else checkIfLeftSoon(LEFT_CHECK_MS)
    }

    /** The scanner is about to cover the controller screen, which is not the player leaving; or it is done. */
    fun setScanning(on: Boolean) {
        scanningUntil = if (on) SystemClock.elapsedRealtime() + SCAN_MS else 0
    }

    fun command(name: String, value: String? = null) {
        if (displays == 0) return
        // Or, with one under way, it is being called off.
        if (name == "calibrate") calibrationUntil = if (game.calStep < 0) SystemClock.elapsedRealtime() + CALIBRATION_MS else 0
        link?.broadcast(Protocol.command(name, value))
    }

    /** The action button: what it does is the game's (fire, pick the game pointed at). */
    fun action(down: Boolean) {
        if (displays == 0) return
        if (down) lastPlayAt = SystemClock.elapsedRealtime()
        link?.broadcast(Protocol.action(down))
    }

    /** A side button went down (-1: left, 1: right), or came up (0). */
    fun side(way: Int) {
        if (displays == 0) return
        if (way != 0) lastPlayAt = SystemClock.elapsedRealtime()
        link?.broadcast(Protocol.command("side", way.toString()))
    }

    /**
     * Whether a touch that began at [downTime] (as a MotionEvent has it) is the grip of a hand that
     * swings the phone, and not a finger on a button. Only in a game played like that.
     */
    fun touchIsGrip(downTime: Long): Boolean = game.grip && guard.swungSince(downTime)

    /** Takes where the phone points now as "towards the TV". Returns the complaint if it cannot. */
    fun recenter(): Int? {
        val q = latest?.q ?: return R.string.toast_no_motion
        heading = headingOf(q) ?: return R.string.toast_point_flat
        link?.broadcast(Protocol.command("recenter"))
        buzz(15, 120)
        onChange?.invoke()
        return null
    }

    /** Forgets the calibration: the paddle goes back to following the phone's tilt. */
    fun clearCalibration() {
        keepCalibration(null)
        onChange?.invoke()
    }

    private fun keepCalibration(json: String?) {
        calibration = json
        calibrationPrefs().edit().apply { if (json == null) remove(CALIBRATION_KEY) else putString(CALIBRATION_KEY, json) }.apply()
        // To every display, the one that made it included: for that one it changes nothing.
        link?.broadcast(Protocol.calibration(json))
    }

    private fun calibrationPrefs() = getSharedPreferences("calibration", Context.MODE_PRIVATE)

    internal fun tune(setting: Tuning.Setting, position: Int) {
        tuning.set(setting, position)
        link?.broadcast(Protocol.tune(setting.key, tuning.value(setting)))
    }

    fun resetTuning() {
        tuning.reset()
        sendTuning()
    }

    private fun sendTuning() {
        val to = link ?: return
        for (text in allTuning()) to.broadcast(text)
    }

    private fun allTuning(): List<String> = tuning.settings.map { Protocol.tune(it.key, tuning.value(it)) }

    private fun goForeground() {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val stop = PendingIntent.getService(
            this, 1, Intent(this, PaddleService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_paddle)
            .setContentTitle(getString(R.string.notification_title))
            .setContentText(getString(R.string.notification_text))
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, getString(R.string.notification_stop), stop).build())
            .build()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (e: RuntimeException) {
            // Without it the paddle still works while the screen is on, which beats not at all.
            Log.w(TAG, "Could not become a foreground service; the paddle will stop with the screen off", e)
        }
    }

    /**
     * Keeps the processor going with the screen off, and the Wi-Fi radio out of power saving.
     * From Android 14 the system honours the Wi-Fi part only while the screen is on, and offers
     * nothing for a screen that is off: there the steady stream itself is what keeps the radio up.
     */
    private fun stayAwake() {
        wakeLock = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "pingswing:paddle")
            .apply {
                setReferenceCounted(false)
                acquire(MAX_AWAKE_MS)
            }
        @Suppress("DEPRECATION")
        wifiLock = applicationContext.getSystemService(WifiManager::class.java)
            ?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "pingswing:paddle")
            ?.apply {
                setReferenceCounted(false)
                acquire()
            }
    }

    /** Serves the game page to the TV. */
    fun standalone() {
        keepMode(STANDALONE, null)
        startServer()
        pages.refresh()
        onChange?.invoke()
    }

    /** Goes into a room. The phone's own server is not needed there, and stops. */
    fun join(address: RoomAddress) {
        // The code on this phone's own TV, which is for the second player's: nobody else is there to serve it.
        if (address.nearby && address.code == CODE && (port == 0 || address.site.endsWith(":$port"))) {
            roomComplaint = R.string.toast_room_own
            onChange?.invoke()
            return
        }
        val id = newRoomId()
        keepMode(address.toString(), id)
        enter(address, id, known = false)
        onChange?.invoke()
    }

    /** Leaves the room, or stops serving the page: the player is to choose again. */
    fun leave() {
        modePrefs().edit().clear().apply()
        unlink()
        onChange?.invoke()
    }

    /** Why the room was left, if it was not the player who did: said once. */
    fun takeRoomComplaint(): Int? = roomComplaint.also { roomComplaint = null }

    private fun modePrefs() = getSharedPreferences("room", Context.MODE_PRIVATE)

    /** [mode] is a room's address, or [STANDALONE]. */
    private fun keepMode(mode: String, roomId: String?) = modePrefs().edit().putString(MODE_KEY, mode)
        .putString(ROOM_ID_KEY, roomId).putLong(LEFT_AT_KEY, System.currentTimeMillis()).apply()

    private fun newRoomId(): String = UUID.randomUUID().toString().replace("-", "")

    /** Ends the link there is, and with it all that is known from it. Returns the number of the next one. */
    private fun unlink(): Int {
        val number = ++linkNumber
        link?.stop()
        link = null
        room = null
        player = 0
        guest = false
        calibrationUntil = 0
        port = 0
        serverError = false
        setDisplays(0)
        return number
    }

    private fun setDisplays(count: Int) {
        displays = count
        if (count == 0) {
            // Nor is there a round any more, in which the keys and the touches are a gripping hand's.
            games = emptyList()
            game = GameState()
        }
    }

    private fun enter(address: RoomAddress, id: String, known: Boolean) {
        val number = unlink()
        room = address
        val listener = object : RoomLink.Listener {
            override fun onPlace(player: Int) = onLink(number) { this@PaddleService.player = player }
            override fun onScreen(here: Boolean) = onLink(number) { setDisplays(if (here) 1 else 0) }
            override fun onMessage(text: String) = hear(number, text)
            // Not which app this is: that is for a page that came from it.
            override fun welcome(): List<String> = allTuning() + Protocol.calibration(calibration)
            override fun onRefused(why: Int) = onLink(number) {
                roomComplaint = when (why) {
                    RoomLink.NO_ROOM -> R.string.toast_room_gone
                    RoomLink.FULL -> R.string.toast_room_full
                    RoomLink.NO_SITE -> R.string.toast_room_no_site
                    else -> R.string.toast_room_closed
                }
                leave()
            }
        }
        link = RoomLink(address, id, listener, known).also { it.start() }
    }

    private fun startServer() {
        val number = unlink()
        player = 1
        serving = pages.page
        val listener = object : GameServer.Listener {
            override fun onStarted(port: Int) = onLink(number) { this@PaddleService.port = port }
            override fun onFailed(error: IOException) = onLink(number) {
                serverError = true
                this@PaddleService.port = 0
            }
            override fun onDisplaysChanged(count: Int) = onLink(number) { setDisplays(count) }
            override fun onGuest(here: Boolean) = onLink(number) { guest = here }

            // A page that has just connected knows none of the player's settings, and may be one
            // left open since before the app got a newer one.
            override fun welcome(): List<String> =
                listOfNotNull(serving?.let { Protocol.page(it.version) }) + allTuning() + Protocol.calibration(calibration)

            override fun onBadMessage(error: RuntimeException) {
                Log.w(TAG, "Dropped a message from the game page", error)
            }

            override fun onMessage(text: String) = hear(number, text)
        }
        link = GameServer(PORTS, CODE, ::loadWebFile, listener).also { it.start() }
    }

    /** What a game page says, by whichever link. On that link's own thread. */
    private fun hear(number: Int, text: String) {
        if (number != linkNumber) return
        // The page's messages are short and all but flat. A long one is not the page's,
        // and parsing deeply nested JSON from a stranger could overflow the stack.
        if (text.length > MAX_MESSAGE_CHARS) return
        val message = try {
            JSONObject(text)
        } catch (e: JSONException) {
            return
        }
        when (message.optString("t")) {
            "hit" -> {
                lastPlayAt = SystemClock.elapsedRealtime()
                buzzForHit(message.optDouble("p"))
            }
            "point" -> buzzForPoint(message.optBoolean("won"))
            "cal" -> {
                val made = Calibration.canonical(message.optJSONObject("v")) ?: return
                onLink(number) {
                    // Whoever has the page, it is the player's to say that theirs is to be replaced.
                    val now = SystemClock.elapsedRealtime()
                    if (now >= calibrationUntil) return@onLink
                    calibrationUntil = 0
                    lastPlayAt = now
                    buzzTwice()     // the last position was taken, and that is all of them
                    keepCalibration(made)
                }
            }
            "games" -> {
                val listed = readGames(message.optJSONArray("v"))
                onLink(number) { games = listed }
            }
            "state" -> onLink(number) {
                val state = readState(message)
                // A calibration position was taken: say so in the hand that is holding it out.
                if (state.calStep > game.calStep && state.calStep > 0) buzz(25, 160)
                val now = SystemClock.elapsedRealtime()
                if (state.calStep >= 0 && now < calibrationUntil) calibrationUntil = now + CALIBRATION_MS
                game = state
                offerPage()
            }
        }
    }

    /** Applies an update from a link's thread on the main thread, unless that link or the service has ended. */
    private fun onLink(number: Int, update: () -> Unit) {
        main.post {
            if (alive && number == linkNumber) {
                update()
                onChange?.invoke()
            }
        }
    }

    /** A page that is being loaded is the latest; the rest of its files are then of that same one. */
    private fun loadWebFile(path: String): ByteArray? {
        if (path == "index.html" || serving == null) serving = pages.page
        return serving?.file(path)
    }

    /** The web site was asked for the page. */
    private fun onPageLooked() {
        if (!alive) return
        val page = pages.page
        if (page == null) {
            main.removeCallbacks(getPage)
            main.postDelayed(getPage, PAGE_RETRY_MS)
        } else if (page.settings !== tuning.settings) {         // it is another one than before
            tuning = Tuning(this, page.settings)
            sendTuning()
            offerPage()
        }
        onChange?.invoke()
    }

    /** Has a TV that shows the menu change to a newer page. A round is not cut short for it. */
    private fun offerPage() {
        val page = pages.page ?: return
        if (room != null || game.game != MENU || page === serving) return
        serving = page
        link?.broadcast(Protocol.page(page.version))
    }

    private fun buzzForHit(power: Double) {
        // The number comes off the network: anything that is not a number counts as a medium hit.
        val p = if (power.isNaN()) 0.5 else power.coerceIn(0.0, 1.0)
        buzz((18 + 40 * p).toLong(), (90 + 165 * p).toInt())
    }

    private fun buzzForPoint(won: Boolean) {
        if (won) {
            buzzTwice()
        } else if (vibrator.hasVibrator()) {
            vibrator.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 160), -1))
        }
    }

    private fun buzzTwice() {
        if (!vibrator.hasVibrator()) return
        vibrator.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 40, 70, 60), -1))
    }

    private fun buzz(millis: Long, amplitude: Int) {
        if (!vibrator.hasVibrator()) return
        val strength = if (vibrator.hasAmplitudeControl()) amplitude.coerceIn(1, 255) else VibrationEffect.DEFAULT_AMPLITUDE
        vibrator.vibrate(VibrationEffect.createOneShot(millis.coerceAtLeast(1), strength))
    }

    companion object {
        const val ACTION_STOP = "dev.pingswing.app.STOP"
        private const val TAG = "PingSwing"
        private const val CHANNEL = "paddle"
        private const val NOTIFICATION_ID = 1
        private const val CALIBRATION_KEY = "v"
        private const val MODE_KEY = "address"
        private const val STANDALONE = "standalone"
        private const val ROOM_ID_KEY = "id"
        private const val LEFT_AT_KEY = "at"
        private const val MODE_KEPT_MS = 10 * 60_000L       // as long as the site keeps a room nobody is in
        private const val PAGE_RETRY_MS = 5000L
        private val PORTS = 8080..8089
        // The same for as long as the app is running, for a second phone that comes back.
        private val CODE = String.format(Locale.ROOT, "%06d", SecureRandom().nextInt(1_000_000))
        const val TENNIS = "tennis"
        const val MENU = "menu"
        val LEVELS = listOf("easy", "normal", "hard")
        private const val MAX_MESSAGE_CHARS = 2048
        private const val MAX_GAMES = 24
        private const val MAX_TEXT_CHARS = 40
        private const val MAX_HINT_CHARS = 160
        private val GAME_ID = Regex("[a-z][a-z0-9-]{0,23}")
        private const val IDLE_CHECK_MS = 30_000L
        private const val NO_DISPLAY_STOP_MS = 3 * 60_000L
        private const val NO_PLAY_STOP_MS = 10 * 60_000L
        private const val LEFT_CHECK_MS = 1500L
        private const val FIRST_LEFT_CHECK_MS = 5000L
        private const val SCAN_MS = 2 * 60_000L
        private const val CALIBRATION_MS = 2 * 60_000L          // the page waits 30 s for each position
        private const val MAX_AWAKE_MS = 3 * 60 * 60_000L

        /** A text of the page's, or "" if it has none: shown on the phone, so never a long one. */
        private fun JSONObject.text(name: String, max: Int = MAX_TEXT_CHARS): String =
            if (isNull(name)) "" else optString(name).take(max)

        /** The page's list of its games. Their ids go back to it in commands: only plain ones are kept. */
        internal fun readGames(list: JSONArray?): List<GameEntry> {
            if (list == null) return emptyList()
            return (0 until minOf(list.length(), MAX_GAMES)).mapNotNull { i ->
                val entry = list.optJSONObject(i) ?: return@mapNotNull null
                val id = entry.text("id")
                val title = entry.text("title")
                if (GAME_ID.matches(id) && id != MENU && title.isNotBlank()) GameEntry(id, title) else null
            }
        }

        /** A page's `state` message: see shell.js. */
        internal fun readState(message: JSONObject) = GameState(
            game = message.text("game").takeIf { GAME_ID.matches(it) },
            phase = message.optString("phase", "idle"),
            you = message.optInt("you"),
            bot = message.optInt("bot"),
            server = message.optString("server", "player"),
            level = message.text("level").takeIf { it in LEVELS } ?: "",
            paused = message.optBoolean("paused"),
            winner = if (message.isNull("winner")) null else message.optString("winner"),
            title = message.text("title"),
            score = message.text("score"),
            sub = message.text("sub"),
            hint = message.text("hint", MAX_HINT_CHARS),
            action = message.text("action"),
            sides = message.optBoolean("sides"),
            grip = message.optBoolean("grip"),
            calStep = message.optInt("cal", -1),
            testStep = message.optInt("test", -1),
            rival = message.text("rival"),
            watching = message.optBoolean("watching"),
        )

        /**
         * Compass-free heading of the phone's top edge, from its orientation quaternion
         * [x, y, z, w]. Null when the phone points too steeply up or down to have one.
         * controller.js (PS.headingOf) uses the same formula.
         */
        fun headingOf(q: FloatArray): Float? {
            val x = 2 * (q[0] * q[1] - q[3] * q[2])
            val y = 1 - 2 * (q[0] * q[0] + q[2] * q[2])
            return if (x * x + y * y < 0.25f) null else atan2(x, y)
        }
    }
}
