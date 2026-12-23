package dev.pingswing.app

import org.json.JSONArray
import org.json.JSONObject

/**
 * The player's calibration: how the phone is turned at the ends of their reach, as the game page
 * measured it (web/js/calibrate.js says what is in it). The phone only keeps it and hands it to
 * every display that connects.
 */
internal object Calibration {

    private val DIRECTIONS = listOf("c", "f", "u", "l", "r")

    /**
     * [v] rewritten as compact JSON holding nothing but a calibration's own numbers, or null if it
     * is not one. It comes off the network, and what is kept is later sent to other displays.
     */
    fun canonical(v: JSONObject?): String? {
        v ?: return null
        val out = StringBuilder("{")
        for (key in DIRECTIONS) {
            if (v.isNull(key)) {
                if (key == "c") return null         // the ready position: nothing works without it
                continue
            }
            val tip = triple(v.optJSONArray(key), -1.05, 1.05) ?: return null
            out.append('"').append(key).append("\":").append(tip).append(',')
        }
        val gain = if (v.isNull("g")) null else triple(v.optJSONArray("g"), 1.0, 4.0) ?: return null
        if (gain != null) out.append("\"g\":").append(gain).append(',')
        out.setLength(out.length - 1)
        return out.append('}').toString()
    }

    /** "[x,y,z]" for an array of exactly three numbers within [min]..[max], else null. */
    private fun triple(array: JSONArray?, min: Double, max: Double): String? {
        if (array == null || array.length() != 3) return null
        val numbers = (0 until 3).map { array.optDouble(it) }
        if (numbers.any { it.isNaN() || it < min || it > max }) return null
        return numbers.joinToString(",", "[", "]")
    }
}
