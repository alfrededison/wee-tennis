package dev.pingswing.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.Editable
import android.text.InputFilter
import android.text.InputType
import android.text.TextWatcher
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import com.journeyapps.barcodescanner.ScanIntentResult
import com.journeyapps.barcodescanner.ScanOptions
import java.util.Locale

/**
 * First the choice between the two modes: Standalone, in which this phone serves the page, and Join room,
 * which takes it into a room of the web site, or to the page of another phone, by the QR code that the
 * screen there shows (or, for the web site, by typing its digits). Then the controller screen: Recenter, the action button of the game that is on, the list of games,
 * the game buttons, the score, the address for the TV, Calibrate, Test range and the settings.
 * Change mode, or Back, leads back to the choice.
 * The paddle itself lives in [PaddleService], which keeps going with the screen off.
 */
class MainActivity : Activity() {

    private lateinit var modes: View
    private lateinit var controller: View
    private lateinit var status: TextView
    private lateinit var score: TextView
    private lateinit var hint: TextView
    private lateinit var address: TextView
    private lateinit var addressLabel: TextView
    private lateinit var steps: TextView
    private lateinit var pauseButton: Button
    private lateinit var levelButton: Button
    private lateinit var newGameButton: Button
    private lateinit var calibrateButton: Button
    private lateinit var rangeButton: Button
    private lateinit var gamesButton: Button
    private lateinit var actionButton: Button
    private lateinit var sideButtons: View
    /** The side button that is held: -1 the left one, 1 the right one, 0 neither. */
    private var side = 0
    /** The touch under way is a gripping hand's, and goes nowhere: see [dispatchTouchEvent]. */
    private var gripping = false
    /** The finger that presses something beside that hand (its pointer id, or [NO_FINGER]), and since when. */
    private var finger = NO_FINGER
    private var fingerDownAt = 0L

    private val main = Handler(Looper.getMainLooper())
    private var paddle: PaddleService? = null
    private var bound = false
    private var lanAddress: String? = null
    /** A room to go into as soon as the service is there to do it. */
    private var roomToJoin: RoomAddress? = null
    /** From Android 13: what Back does on the controller screen, while that is showing. */
    private var backToModes: OnBackInvokedCallback? = null

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            paddle = (binder as PaddleService.Local).service.also {
                it.onChange = ::render
                it.onStopRequested = ::finish
                it.setWatched(true)
            }
            joinRoom()
            render()
        }

        override fun onServiceDisconnected(name: ComponentName) {
            paddle = null
            render()
        }
    }

    // Re-read the address every couple of seconds while on screen. Nothing announces a hotspot
    // being switched on (it is not the phone's "default network"), so asking is the reliable way.
    private val addressPoll = object : Runnable {
        override fun run() {
            val found = Lan.findAddress()
            if (found != lanAddress) {
                lanAddress = found
                render()
            }
            main.postDelayed(this, ADDRESS_POLL_MS)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        layoutInflater.inflate(R.layout.modes, findViewById(android.R.id.content))
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        modes = findViewById(R.id.modes)
        controller = findViewById(R.id.controller)
        status = findViewById(R.id.status)
        score = findViewById(R.id.score)
        hint = findViewById(R.id.hint)
        address = findViewById(R.id.address)
        addressLabel = findViewById(R.id.address_label)
        steps = findViewById(R.id.steps)
        pauseButton = findViewById(R.id.pause)
        levelButton = findViewById(R.id.level)
        newGameButton = findViewById(R.id.new_game)
        calibrateButton = findViewById(R.id.calibrate)

        findViewById<Button>(R.id.mode_standalone).setOnClickListener { paddle?.standalone() }
        findViewById<Button>(R.id.mode_join).setOnClickListener { scanRoom() }
        findViewById<Button>(R.id.mode_type_code).setOnClickListener { typeRoom() }
        findViewById<Button>(R.id.change_mode).setOnClickListener { paddle?.leave() }
        findViewById<Button>(R.id.recenter).setOnClickListener { recenter() }
        findViewById<Button>(R.id.settings).setOnClickListener { showSettings() }
        calibrateButton.setOnClickListener { calibrate() }
        rangeButton = findViewById(R.id.range_test)
        rangeButton.setOnClickListener { testRange() }
        gamesButton = findViewById(R.id.games)
        gamesButton.setOnClickListener { showGames() }
        actionButton = findViewById(R.id.action)
        // Down and up both matter: a game may fire for as long as the button is held.
        actionButton.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> paddle?.action(true)
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> paddle?.action(false)
            }
            false
        }
        sideButtons = findViewById(R.id.sides)
        onSide(findViewById(R.id.side_left), -1)
        onSide(findViewById(R.id.side_right), 1)
        pauseButton.setOnClickListener { paddle?.command("pause") }
        newGameButton.setOnClickListener { paddle?.command("restart") }
        levelButton.setOnClickListener {
            val level = paddle?.game?.level ?: return@setOnClickListener
            val levels = PaddleService.LEVELS
            paddle?.command("level", levels[(levels.indexOf(level) + 1) % levels.size])
        }

        // Only so that the "paddle is running" notification can be seen; it runs either way.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 0)
        } else if (savedInstanceState == null) {
            askToRunWithScreenOff()
        }
        render()
        if (savedInstanceState == null) takeLink(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        takeLink(intent)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        askToRunWithScreenOff()         // one question at a time
    }

    /**
     * Asks, each time the app is opened until the answer is yes, to be exempt from battery
     * optimisation. Without that, Samsung phones freeze the whole app, foreground service and all,
     * two minutes after the screen goes off, and the motion and the link stop with it.
     */
    @SuppressLint("BatteryLife")        // the app is not on Google Play, whose rules this is about
    private fun askToRunWithScreenOff() {
        if (getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)) return
        try {
            startActivity(
                Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))
            )
        } catch (e: ActivityNotFoundException) {
            Log.w("PingSwing", "This phone cannot ask for the battery exemption; the paddle may stop with the screen off", e)
        }
    }

    override fun onStart() {
        super.onStart()
        val service = Intent(this, PaddleService::class.java)
        startForegroundService(service)
        bound = bindService(service, connection, Context.BIND_AUTO_CREATE)
        addressPoll.run()
    }

    override fun onStop() {
        super.onStop()
        main.removeCallbacks(addressPoll)
        pushSide(0)
        paddle?.let {
            it.onChange = null
            it.onStopRequested = null
            it.setWatched(false)
        }
        paddle = null
        if (bound) unbindService(connection)
        bound = false
        // Closed for good: the paddle goes too. Otherwise the service works out for itself
        // whether the screen merely went off (it carries on) or the player has left (it stops).
        if (isFinishing) stopService(Intent(this, PaddleService::class.java))
    }

    /** Back on the controller screen, before Android 13; since then it is [backToModes]. */
    @Deprecated("Deprecated in Java")
    @SuppressLint("GestureBackNavigation")
    override fun onBackPressed() {
        if (inMode()) paddle?.leave() else @Suppress("DEPRECATION") super.onBackPressed()
    }

    private fun inMode() = paddle?.inMode == true

    /** Shows the choice of the mode, or the controller screen once it is made. */
    private fun showScreen(chosen: Boolean) {
        modes.visibility = if (chosen) View.GONE else View.VISIBLE
        controller.visibility = if (chosen) View.VISIBLE else View.GONE
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || chosen == (backToModes != null)) return
        if (chosen) {
            backToModes = OnBackInvokedCallback { paddle?.leave() }.also {
                onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, it)
            }
        } else {
            backToModes?.let { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
            backToModes = null
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (!inMode()) return super.onKeyDown(keyCode, event)
        // The volume keys are the two buttons a hand gripping the phone can find without looking.
        when (keyCode) {
            // In a round played by swinging the phone they are under the very fingers that grip it. A
            // Recenter with the arm drawn back would take the wall behind the player for the screen:
            // there it is the button on the screen that recenters, and a pause is not for a swing.
            KeyEvent.KEYCODE_VOLUME_UP -> if (event.repeatCount == 0 && paddle?.game?.grip != true) recenter()
            KeyEvent.KEYCODE_VOLUME_DOWN -> if (event.repeatCount == 0 && !isGrip(event.eventTime)) paddle?.command("pause")
            else -> return super.onKeyDown(keyCode, event)
        }
        return true
    }

    override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean =
        inMode() && (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) ||
            super.onKeyUp(keyCode, event)

    /** The buttons work as ever, but not for a hand that swings or shakes the phone it is around. */
    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            gripping = false
            finger = NO_FINGER
        }
        if (!gripping) {
            if (!isGrip(event.downTime)) return super.dispatchTouchEvent(event)
            gripping = true
            if (event.actionMasked != MotionEvent.ACTION_DOWN) {
                // It rested on something before the swing began: that is let go of, and not pressed.
                val cancel = MotionEvent.obtain(event)
                cancel.action = MotionEvent.ACTION_CANCEL
                super.dispatchTouchEvent(cancel)
                cancel.recycle()
            }
            // It may be a finger's press that shows it: that one is seen to below.
            if (event.actionMasked != MotionEvent.ACTION_POINTER_DOWN) return true
        }
        // The hand may stay on the glass from one throw to the next. To the system a finger that
        // presses a button meanwhile belongs to that same long touch, so it is passed on alone.
        val at = event.actionIndex
        when (event.actionMasked) {
            MotionEvent.ACTION_POINTER_DOWN -> if (finger == NO_FINGER && !isGrip(event.eventTime)) {
                finger = event.getPointerId(at)
                fingerDownAt = event.eventTime
                // More of the hand on the bare screen is no finger: the next one may be.
                if (!passOn(event, at, MotionEvent.ACTION_DOWN)) finger = NO_FINGER
            }
            MotionEvent.ACTION_MOVE -> if (finger != NO_FINGER) {
                if (isGrip(fingerDownAt)) letGo(event) else passOn(event, event.findPointerIndex(finger), MotionEvent.ACTION_MOVE)
            }
            MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_UP -> if (event.getPointerId(at) == finger) {
                if (isGrip(fingerDownAt)) {
                    letGo(event)
                } else {
                    passOn(event, at, MotionEvent.ACTION_UP)
                    finger = NO_FINGER
                }
            }
            MotionEvent.ACTION_CANCEL -> if (finger != NO_FINGER) letGo(event)
        }
        return true
    }

    private fun isGrip(since: Long) = paddle?.touchIsGrip(since) == true

    /** Calls the finger's press off. */
    private fun letGo(event: MotionEvent) {
        passOn(event, event.findPointerIndex(finger), MotionEvent.ACTION_CANCEL)
        finger = NO_FINGER
    }

    /** Passes on what the pointer at index [at] does as the touch of a single finger. Returns whether anything took it. */
    private fun passOn(event: MotionEvent, at: Int, action: Int): Boolean {
        if (at < 0) return false
        val alone = MotionEvent.obtain(fingerDownAt, event.eventTime, action, event.getX(at), event.getY(at), event.metaState)
        return super.dispatchTouchEvent(alone).also { alone.recycle() }
    }

    @SuppressLint("ClickableViewAccessibility")     // what it does is in the holding, not in a click
    private fun onSide(button: View, way: Int) = button.setOnTouchListener { _, event ->
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> pushSide(way)
            // With both held the last one pressed counts, and letting go of the other changes nothing.
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> if (side == way) pushSide(0)
        }
        false
    }

    private fun pushSide(way: Int) {
        if (way == side) return
        side = way
        paddle?.side(way)
    }

    private fun recenter() {
        val complaint = paddle?.recenter() ?: return
        Toast.makeText(this, complaint, Toast.LENGTH_SHORT).show()
    }

    /** Opens the camera for the QR code of a room; [onActivityResult] gets what it says. */
    private fun scanRoom() {
        val scan = ScanOptions()
            .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            .setPrompt(getString(R.string.room_scan))
            .setBeepEnabled(false)
            .setOrientationLocked(true)         // upright, as the manifest has it
        paddle?.setScanning(true)
        startActivityForResult(scan.createScanIntent(this), SCAN)
    }

    /** Asks for the six digits of a room of the web site. */
    private fun typeRoom() {
        val site = getString(R.string.room_site)
        fun typed(text: CharSequence) = RoomAddress.parse("$site/pad#$text")
        val pad = (24 * resources.displayMetrics.density).toInt()
        val code = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_NUMBER
            imeOptions = EditorInfo.IME_ACTION_GO
            filters = arrayOf(InputFilter.LengthFilter(6))
            hint = "000000"
            gravity = Gravity.CENTER
            textSize = 32f
            typeface = Typeface.MONOSPACE
            letterSpacing = 0.2f
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle(R.string.room_type_title)
            .setMessage(getString(R.string.room_type_how, site.substringAfter("://")))
            .setView(FrameLayout(this).apply {
                setPadding(pad, 0, pad, 0)
                addView(code)
            })
            .setPositiveButton(R.string.room_join) { _, _ ->
                roomToJoin = typed(code.text)
                joinRoom()
            }
            .setNegativeButton(android.R.string.cancel, null)
            .create()
        dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
        dialog.show()
        code.requestFocus()
        val join = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
        join.isEnabled = false
        code.addTextChangedListener(object : TextWatcher {
            override fun afterTextChanged(text: Editable) { join.isEnabled = typed(text) != null }
            override fun beforeTextChanged(text: CharSequence, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(text: CharSequence, start: Int, before: Int, count: Int) = Unit
        })
        code.setOnEditorActionListener { _, _, _ ->
            if (join.isEnabled) join.performClick()
            true
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != SCAN) return
        paddle?.setScanning(false)
        val text = ScanIntentResult.parseActivityResult(resultCode, data).contents ?: return       // called off
        val address = RoomAddress.parse(text)
        if (address == null) {
            Toast.makeText(this, R.string.toast_not_a_room, Toast.LENGTH_LONG).show()
            return
        }
        roomToJoin = address
        joinRoom()
    }

    /**
     * The page that a room's QR code leads a browser to hands the room over with
     * pingswing://join?room=<its address>. Any page could, so the player is asked first: who is in a room gets the phone's motion.
     */
    private fun takeLink(intent: Intent) {
        val link = intent.data?.takeIf { intent.action == Intent.ACTION_VIEW && it.isHierarchical } ?: return
        val address = RoomAddress.parse(link.getQueryParameter("room"))
        if (address == null) {
            Toast.makeText(this, R.string.toast_not_a_room, Toast.LENGTH_LONG).show()
            return
        }
        AlertDialog.Builder(this)
            .setTitle(getString(R.string.room_ask, address.spoken))
            .setMessage(getString(R.string.room_ask_site, address.host))
            .setPositiveButton(R.string.room_join) { _, _ ->
                roomToJoin = address
                joinRoom()
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun joinRoom() {
        val to = roomToJoin ?: return
        val service = paddle ?: return              // it is on its way: onServiceConnected comes back here
        roomToJoin = null
        service.join(to)
    }

    /** The TV's games to pick from, and the way back to its list of them. */
    private fun showGames() {
        val games = paddle?.games.orEmpty()
        if (games.isEmpty()) {
            val how = if (paddle?.room == null) R.string.hint_open_address else R.string.hint_room_waiting
            Toast.makeText(this, how, Toast.LENGTH_SHORT).show()
            return
        }
        val names = (games.map { it.title } + getString(R.string.games_all)).toTypedArray()
        AlertDialog.Builder(this)
            .setTitle(R.string.games)
            .setItems(names) { _, which ->
                if (which < games.size) paddle?.command("game", games[which].id) else paddle?.command("menu")
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    /**
     * Starts the calibration, which the TV then leads the player through (or stops the one under
     * way). With a calibration already kept, asks first whether to make a new one or drop it.
     */
    private fun calibrate() {
        val p = paddle ?: return
        when {
            p.game.calStep >= 0 -> p.command("calibrate")
            p.displays == 0 || !p.aimed -> Toast.makeText(this, R.string.toast_calibrate_first, Toast.LENGTH_SHORT).show()
            p.calibration == null -> p.command("calibrate")
            else -> AlertDialog.Builder(this)
                .setTitle(R.string.calibrated)
                .setItems(arrayOf(getString(R.string.calibrate_again), getString(R.string.calibrate_remove))) { _, which ->
                    if (which == 0) paddle?.command("calibrate") else paddle?.clearCalibration()
                }
                .setNegativeButton(android.R.string.cancel, null)
                .show()
        }
    }

    /**
     * Starts a range test, in which the TV shows spots to take the paddle to (or stops the one
     * under way).
     */
    private fun testRange() {
        val p = paddle ?: return
        if (p.game.testStep < 0 && (p.displays == 0 || !p.aimed)) {
            Toast.makeText(this, R.string.toast_calibrate_first, Toast.LENGTH_SHORT).show()
        } else {
            p.command("range")
        }
    }

    /** A slider for every setting in web/tuning.json. Changes reach the TV as the slider moves. */
    private fun showSettings() {
        val tuning = paddle?.tuning ?: return
        if (tuning.settings.isEmpty()) {            // they come with the games
            Toast.makeText(this, pageHint(paddle), Toast.LENGTH_LONG).show()
            return
        }
        val pad = (16 * resources.displayMetrics.density).toInt()
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, 0, pad, pad)
        }
        val refresh = ArrayList<() -> Unit>()
        for (setting in tuning.settings) {
            val label = TextView(this).apply {
                text = setting.label
                setTextColor(getColor(R.color.text))
                textSize = 16f
            }
            val value = TextView(this).apply {
                setTextColor(getColor(R.color.accent))
                textSize = 16f
                typeface = Typeface.MONOSPACE
            }
            val bar = SeekBar(this).apply { max = setting.steps }
            val show = {
                val number = String.format(Locale.US, "%.2f", setting.valueAt(bar.progress))
                value.text = if (bar.progress == setting.defaultStep) number else getString(R.string.settings_changed, number)
            }
            refresh += {
                bar.progress = tuning.position(setting)
                show()
            }
            bar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(seekBar: SeekBar, progress: Int, fromUser: Boolean) {
                    show()
                    if (fromUser) paddle?.tune(setting, progress)
                }
                override fun onStartTrackingTouch(seekBar: SeekBar) = Unit
                override fun onStopTrackingTouch(seekBar: SeekBar) = Unit
            })
            val heading = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                setPadding(0, pad, 0, pad / 4)
                addView(label, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
                addView(value)
            }
            list.addView(heading)
            list.addView(bar)
            list.addView(TextView(this).apply {
                text = setting.hint
                setTextColor(getColor(R.color.muted))
                textSize = 12f
            })
        }
        refresh.forEach { it() }
        val dialog = AlertDialog.Builder(this)
            .setTitle(R.string.settings)
            .setView(ScrollView(this).apply { addView(list) })
            .setPositiveButton(R.string.settings_done, null)
            .setNeutralButton(R.string.settings_reset, null)
            .create()
        dialog.show()
        // Set here, not in the builder, so that Reset leaves the dialog open.
        dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener {
            paddle?.resetTuning()
            refresh.forEach { it() }
        }
    }

    /** What to say while there are no games to serve. */
    private fun pageHint(p: PaddleService?) = when (p?.pageTrouble) {
        null -> R.string.hint_page_loading
        PageStore.Trouble.NO_ANSWER -> R.string.hint_page_no_answer
        PageStore.Trouble.APP_TOO_OLD -> R.string.hint_page_app_too_old
    }

    private fun render() {
        val p = paddle
        if (p != null) showScreen(p.inMode)         // it is there in a moment: until then, what was showing
        val game = p?.game ?: PaddleService.GameState()
        val port = p?.port ?: 0
        val serverError = p?.serverError ?: false
        val connected = (p?.displays ?: 0) > 0
        val aimed = p?.aimed ?: false
        // Without the games there is nothing to see at the address yet.
        val pageMissing = p != null && p.pageMissing && !connected
        val url = lanAddress?.takeIf { port != 0 && !pageMissing }?.let { "http://$it:$port" }

        val room = p?.room
        p?.takeRoomComplaint()?.let { Toast.makeText(this, it, Toast.LENGTH_LONG).show() }

        address.text = room?.spoken ?: url ?: getString(
            if (serverError) R.string.address_failed else if (pageMissing) R.string.address_no_page else R.string.address_none
        )
        addressLabel.text = when {
            room == null -> getString(R.string.address_label)
            room.nearby -> getString(R.string.room_label_nearby)
            else -> getString(R.string.room_label, room.host)
        }
        steps.setText(if (room == null) R.string.steps else if (room.nearby) R.string.steps_room_nearby else R.string.steps_room)
        status.text = when {
            room == null -> getString(if (!connected) R.string.status_waiting else if (p?.guest == true) R.string.status_two else R.string.status_connected)
            p.player > 0 -> getString(R.string.status_player, p.player)
            else -> getString(R.string.status_connecting)
        }
        status.setTextColor(getColor(if (connected) R.color.good else R.color.muted))
        val tennis = game.isTennis
        val menu = game.game == PaddleService.MENU
        score.text = when {
            game.watching -> game.title.ifEmpty { getString(R.string.game_tennis) }
            tennis -> getString(R.string.score, game.you, game.bot, game.rival.ifEmpty { getString(R.string.bot) }.uppercase(Locale.US))
            menu -> getString(R.string.score_menu)
            game.sub.isEmpty() -> game.score
            else -> getString(R.string.score_arcade, game.score, game.sub)
        }
        // What the TV is waiting for comes first; then what the game that is on has to say.
        val waitingFor = when {
            p != null && !p.sensorsAvailable -> R.string.hint_no_sensor
            room != null && p.player == 0 -> if (room.nearby) R.string.hint_room_connecting_nearby else R.string.hint_room_connecting
            room != null && !connected -> R.string.hint_room_waiting
            room == null && pageMissing && !serverError -> pageHint(p)
            room == null && url == null -> if (serverError) R.string.hint_server_failed else R.string.hint_no_network
            !connected -> R.string.hint_open_address
            !aimed && !menu -> R.string.hint_recenter
            else -> null
        }
        when {
            waitingFor != null -> hint.setText(waitingFor)
            game.watching -> hint.text = getString(R.string.hint_watching, 3 - (p?.player ?: 1))
            menu -> hint.setText(if (aimed) R.string.hint_menu else R.string.hint_menu_unaimed)
            tennis -> hint.setText(
                when {
                    game.calStep >= 0 -> R.string.hint_calibrating
                    game.testStep >= 0 -> R.string.hint_range_test
                    game.paused -> R.string.hint_paused
                    game.phase == "over" -> when {
                        game.winner == "player" -> R.string.hint_won
                        game.rival.isEmpty() -> R.string.hint_lost
                        else -> R.string.hint_lost_rival
                    }
                    game.phase == "serve" && game.server == "player" -> R.string.hint_serve
                    else -> R.string.hint_play
                }
            )
            game.paused -> hint.setText(R.string.hint_paused)
            game.phase == "over" -> hint.setText(R.string.hint_over)
            else -> hint.text = game.hint
        }

        val canPlay = connected && aimed
        val midMatch = canPlay && !menu && !game.watching && game.phase != "idle" && game.phase != "over"
        pauseButton.isEnabled = midMatch
        pauseButton.setText(if (game.paused) R.string.resume else R.string.pause)
        newGameButton.isEnabled = canPlay && !menu
        levelButton.isEnabled = connected && !game.watching && game.level.isNotEmpty()
        gamesButton.isEnabled = connected
        gamesButton.text = when {
            !connected || menu -> getString(R.string.games)
            tennis -> getString(R.string.games_current, getString(R.string.game_tennis))
            else -> getString(R.string.games_current, game.title)
        }
        // The big button under Recenter is the game's own: there only when the game has a use for it.
        val action = game.action.takeIf { connected && it.isNotEmpty() }
        actionButton.visibility = if (action == null) View.GONE else View.VISIBLE
        actionButton.text = action?.uppercase(Locale.US)
        sideButtons.visibility = if (connected && game.sides) View.VISIBLE else View.GONE
        if (sideButtons.visibility != View.VISIBLE) pushSide(0)
        // Calibrating and the range test are table tennis's.
        val atTable = !connected || (tennis && !game.watching)
        calibrateButton.isEnabled = atTable
        calibrateButton.setText(
            when {
                game.calStep >= 0 -> R.string.calibrate_stop
                p?.calibration != null -> R.string.calibrated
                else -> R.string.calibrate
            }
        )
        rangeButton.setText(if (game.testStep >= 0) R.string.range_test_stop else R.string.range_test)
        rangeButton.isEnabled = game.calStep < 0 && atTable
        levelButton.text = when (game.level) {
            "easy" -> getString(R.string.level, getString(R.string.level_easy))
            "normal" -> getString(R.string.level, getString(R.string.level_normal))
            "hard" -> getString(R.string.level, getString(R.string.level_hard))
            else -> getString(R.string.level_none)
        }
    }

    private companion object {
        const val ADDRESS_POLL_MS = 2000L
        const val NO_FINGER = -1
        const val SCAN = 1
    }
}
