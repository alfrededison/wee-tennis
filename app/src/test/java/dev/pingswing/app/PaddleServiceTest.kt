package dev.pingswing.app

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PaddleServiceTest {
    private fun games(json: String) = PaddleService.readGames(JSONArray(json)).map { it.id to it.title }

    @Test
    fun `the page's games are listed in its order`() {
        assertEquals(
            listOf("tennis" to "Table Tennis", "gift-catch" to "Gift Catch"),
            games("""[{"id":"tennis","title":"Table Tennis"},{"id":"gift-catch","title":"Gift Catch"}]"""),
        )
        assertTrue(PaddleService.readGames(null).isEmpty())
    }

    @Test
    fun `a game whose id could not go back in a command is left out`() {
        // The id goes into the JSON of a command as it is, so it must be nothing but a plain name.
        val odd = """[{"id":"a\"b","title":"Quote"},{"id":"Has Space","title":"x"},{"id":"menu","title":"x"},
            {"id":"","title":"x"},{"title":"No id"},{"id":"ok"},{"id":"ok","title":"  "},7,null,
            {"id":"fine","title":"Fine"}]"""
        assertEquals(listOf("fine" to "Fine"), games(odd))
    }

    @Test
    fun `a long list and long titles are cut short`() {
        val many = (1..60).joinToString(",", "[", "]") { """{"id":"g$it","title":"${"T".repeat(100)}"}""" }
        val listed = PaddleService.readGames(JSONArray(many))
        assertEquals(24, listed.size)
        assertTrue(listed.all { it.title.length == 40 })
    }

    private fun state(json: String) = PaddleService.readState(JSONObject(json))

    @Test
    fun `the page says which buttons a game has and whether the phone is swung in it`() {
        val bowling = state("""{"t":"state","game":"bowling","phase":"play","title":"Bowling","sides":true,"grip":true}""")
        assertTrue(bowling.sides && bowling.grip)
        // A page from before there were such games says neither, and nonsense is no.
        for (other in listOf("""{"t":"state","game":"goalie"}""", """{"t":"state","sides":7,"grip":"x"}""")) {
            assertFalse(state(other).sides || state(other).grip)
        }
    }

    @Test
    fun `in a room the page says who the other player is and when this one only looks on`() {
        val match = state("""{"t":"state","game":"tennis","you":3,"bot":5,"rival":"Player 2","player":1,"watching":false}""")
        assertEquals("Player 2", match.rival)
        assertFalse(match.watching)
        assertTrue(state("""{"t":"state","game":"splash-run","watching":true}""").watching)
        assertEquals("", state("""{"t":"state","game":"tennis"}""").rival)
    }

    private val guard = PaddleService.SwingGuard()
    private fun turning(speed: Float) = floatArrayOf(0f, speed, 0f)

    @Test
    fun `a touch during a swing or right after it is the gripping hand's`() {
        assertFalse(guard.swungSince(0))
        guard.sample(turning(1.8f), floatArrayOf(6f, 0f, 0f), 1000)
        assertFalse("a step to the side is no swing", guard.swungSince(1000))
        guard.sample(turning(9f), null, 2000)
        assertTrue("it lay there before the swing began", guard.swungSince(1500))
        assertTrue("just after it", guard.swungSince(2150))
        assertFalse("the phone has come to rest", guard.swungSince(2300))
    }

    @Test
    fun `a shake counts as well as a swing and a phone without these sensors never does`() {
        guard.sample(null, floatArrayOf(0f, 12f, 0f), 1000)
        assertTrue(guard.swungSince(1100))
        val none = PaddleService.SwingGuard()
        none.sample(null, null, 1000)
        assertFalse(none.swungSince(1000))
    }
}
