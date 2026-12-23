package dev.pingswing.app

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.HandlerThread

/**
 * Reads the sensors that make the phone a paddle and delivers one [Sample] per orientation update
 * (about 100 a second), on a background thread.
 */
class MotionSensors(context: Context, private val onSample: (Sample) -> Unit) : SensorEventListener {

    /**
     * @param q device orientation as a quaternion [x, y, z, w]
     * @param gyro angular velocity in rad/s (device axes), or null without a gyroscope
     * @param accel acceleration without gravity in m/s^2 (device axes), or null if unavailable
     */
    class Sample(val timeMs: Long, val q: FloatArray, val gyro: FloatArray?, val accel: FloatArray?)

    private val manager = context.getSystemService(SensorManager::class.java)

    // The game rotation vector ignores the compass, so magnets and TV speakers do not disturb it.
    private val rotation: Sensor? = manager.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
        ?: manager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
    private val gyroscope: Sensor? = manager.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
    private val linear: Sensor? = manager.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION)

    val available: Boolean get() = rotation != null

    private var thread: HandlerThread? = null

    // Touched only on the sensor thread. Gyroscope and acceleration can arrive faster than the
    // orientation; the strongest reading since the last sample is kept so a swing's peak survives.
    private val wxyz = FloatArray(4)
    private val gyro = Peak()
    private val accel = Peak()

    fun start() {
        if (thread != null || rotation == null) return
        val worker = HandlerThread("motion").also { it.start() }
        thread = worker
        val handler = Handler(worker.looper)
        for (sensor in listOfNotNull(rotation, gyroscope, linear)) {
            manager.registerListener(this, sensor, SAMPLE_PERIOD_US, handler)
        }
    }

    fun stop() {
        manager.unregisterListener(this)
        thread?.quitSafely()
        thread = null
    }

    override fun onSensorChanged(event: SensorEvent) {
        when (event.sensor.type) {
            Sensor.TYPE_GYROSCOPE -> gyro.offer(event.values)
            Sensor.TYPE_LINEAR_ACCELERATION -> accel.offer(event.values)
            else -> {
                SensorManager.getQuaternionFromVector(wxyz, event.values)
                onSample(
                    Sample(
                        timeMs = event.timestamp / 1_000_000,
                        q = floatArrayOf(wxyz[1], wxyz[2], wxyz[3], wxyz[0]),
                        gyro = gyro.take(),
                        accel = accel.take(),
                    )
                )
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit

    /** Holds the largest 3-axis reading offered since the last [take], then falls back to the latest. */
    private class Peak {
        private val held = FloatArray(3)
        private var heldSquared = -1f
        private var seen = false

        fun offer(v: FloatArray) {
            val squared = v[0] * v[0] + v[1] * v[1] + v[2] * v[2]
            if (squared >= heldSquared) {
                held[0] = v[0]; held[1] = v[1]; held[2] = v[2]
                heldSquared = squared
            }
            seen = true
        }

        fun take(): FloatArray? {
            if (!seen) return null
            heldSquared = -1f       // the next reading replaces this one, whatever its size
            return held.copyOf()
        }
    }

    private companion object {
        const val SAMPLE_PERIOD_US = 10_000
    }
}
