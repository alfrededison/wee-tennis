package dev.pingswing.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CalibrationTest {
    private fun canonical(json: String) = Calibration.canonical(JSONObject(json))

    @Test
    fun keepsACalibrationsNumbersAndNothingElse() {
        assertEquals(
            """{"c":[0.0,0.2,-0.98],"l":[-0.63,0.2,-0.75],"g":[2.0,1.5,1.83]}""",
            canonical("""{"g":[2,1.5,1.83],"l":[-0.63,0.2,-0.75],"c":[0,0.2,-0.98],"f":null,"extra":{"a":[1]}}"""),
        )
        assertEquals("""{"c":[0.0,0.0,-1.0]}""", canonical("""{"c":[0,0,-1]}"""))
    }

    @Test
    fun refusesWhatIsNotACalibration() {
        assertNull(Calibration.canonical(null))
        for (bad in listOf(
            """{}""",
            """{"l":[0,0,-1]}""",
            """{"c":[0,0]}""",
            """{"c":[0,0,-1,0]}""",
            """{"c":[0,0,-7]}""",
            """{"c":[0,"x",-1]}""",
            """{"c":"[0,0,-1]"}""",
            """{"c":[0,0,-1],"r":{"x":1}}""",
            """{"c":[0,0,-1],"g":[2,2,40]}""",
            """{"c":[0,0,-1],"g":[2,2]}""",
        )) {
            assertNull(bad, canonical(bad))
        }
    }
}
