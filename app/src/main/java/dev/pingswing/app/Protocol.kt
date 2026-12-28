package dev.pingswing.app

/** The JSON the phone sends to the game page. The page's side is documented in web/js/shell.js. */
internal object Protocol {

    /** One motion sample; `y` (the Recenter heading) is left out until the player has aimed. */
    fun motion(sample: MotionSensors.Sample, heading: Float?): String = buildString(192) {
        append("{\"t\":\"m\",\"ts\":").append(sample.timeMs)
        append(",\"q\":").appendArray(sample.q)
        sample.gyro?.let { append(",\"g\":").appendArray(it) }
        sample.accel?.let { append(",\"a\":").appendArray(it) }
        if (heading != null) append(",\"y\":").appendNumber(heading)
        append('}')
    }

    /**
     * A button press: pause, restart, recenter, calibrate, range, menu, level with the level's key
     * as [value], side with -1, 1 or 0, or game with the game's id. [value] goes out as it is: it
     * must need no escaping.
     */
    fun command(name: String, value: String? = null): String =
        if (value == null) "{\"t\":\"cmd\",\"c\":\"$name\"}" else "{\"t\":\"cmd\",\"c\":\"$name\",\"v\":\"$value\"}"

    /** The action button going down or coming up. */
    fun action(down: Boolean): String = "{\"t\":\"cmd\",\"c\":\"act\",\"v\":${if (down) 1 else 0}}"

    /** A setting from the phone's Settings screen: [key] is one of the page's PS.TUNING. */
    fun tune(key: String, value: Double): String = "{\"t\":\"cmd\",\"c\":\"tune\",\"k\":\"$key\",\"v\":$value}"

    /** The version of the page that the app serves ([GamePage.version]): a page of another one reloads itself. */
    fun page(version: String): String = "{\"t\":\"cmd\",\"c\":\"app\",\"v\":\"$version\"}"

    /** The calibration the phone keeps ([Calibration.canonical]'s JSON), or that there is none. */
    fun calibration(json: String?): String = "{\"t\":\"cmd\",\"c\":\"cal\",\"v\":${json ?: "null"}}"

    private fun StringBuilder.appendArray(values: FloatArray): StringBuilder {
        append('[')
        for (i in values.indices) {
            if (i > 0) append(',')
            appendNumber(values[i])
        }
        return append(']')
    }

    // Float.toString never produces anything JSON cannot read, except for NaN and the infinities.
    private fun StringBuilder.appendNumber(value: Float): StringBuilder =
        if (value.isFinite()) append(value) else append('0')
}
