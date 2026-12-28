package dev.pingswing.app

import android.content.Context
import org.json.JSONArray
import kotlin.math.roundToInt

/**
 * The settings that decide how the phone's motion drives the paddle. The page owns what they mean
 * (PS.TUNING in web/js/physics.js) and describes them as sliders (web/tuning.json): [settings], which are none
 * before there is a page. The values the player picks are kept here and sent to the page.
 */
internal class Tuning(context: Context, val settings: List<Setting>) {

    /** One slider: [steps] positions of [step] starting at [min], resting on [defaultStep]. */
    class Setting(
        val key: String,
        val label: String,
        val hint: String,
        val min: Double,
        val step: Double,
        val steps: Int,
        val defaultStep: Int,
    ) {
        fun valueAt(position: Int): Double {
            val value = min + step * position.coerceIn(0, steps)
            return (value * 1000).roundToInt() / 1000.0        // 0.1 * 3 is not 0.3
        }
    }

    private val prefs = context.getSharedPreferences("tuning", Context.MODE_PRIVATE)

    /** The slider position the player chose, or the default. */
    fun position(setting: Setting): Int = prefs.getInt(setting.key, setting.defaultStep).coerceIn(0, setting.steps)

    fun value(setting: Setting): Double = setting.valueAt(position(setting))

    fun set(setting: Setting, position: Int) {
        prefs.edit().putInt(setting.key, position.coerceIn(0, setting.steps)).apply()
    }

    fun reset() {
        prefs.edit().clear().apply()
    }

    companion object {
        private val KEY = Regex("[A-Za-z]+")

        /** Reads web/tuning.json. */
        fun read(array: JSONArray): List<Setting> = (0 until array.length()).map { i ->
            val o = array.getJSONObject(i)
            val min = o.getDouble("min")
            val step = o.getDouble("step").also { require(it > 0) { "bad step $it" } }
            Setting(
                key = o.getString("key").also { require(KEY.matches(it)) { "bad setting key $it" } },
                label = o.getString("label"),
                hint = o.getString("hint"),
                min = min,
                step = step,
                steps = ((o.getDouble("max") - min) / step).roundToInt().also { require(it >= 0) { "bad range" } },
                defaultStep = ((o.getDouble("value") - min) / step).roundToInt(),
            )
        }
    }
}
