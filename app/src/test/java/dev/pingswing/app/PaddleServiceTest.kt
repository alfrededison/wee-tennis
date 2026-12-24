package dev.pingswing.app

import org.json.JSONArray
import org.junit.Assert.assertEquals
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
}
