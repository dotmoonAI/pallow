import com.dotmoon.pallow.PallowService.Companion.sticks
import org.junit.Assert.*
import org.junit.Test

class SticksTest {
    @Test fun onlyGoesForward() {
        for (v in listOf("0.1.1", "0.10.0", "1.0.0")) assertTrue(v, com.dotmoon.pallow.Net.newer(v, "0.1.0"))
        for (v in listOf("0.1.0", "0.0.9", "", "soon")) assertFalse(v, com.dotmoon.pallow.Net.newer(v, "0.1.0"))
    }
    @Test fun aSentenceDoesNotStickToTheLastOne() {
        assertTrue(sticks('.', "And tell Marcus."))
        assertTrue(sticks('a', "9 horas"))
        assertTrue(sticks("🔥".last(), "One, two."))
        assertTrue(sticks("❤️".last(), "One, two."))
        assertFalse(sticks("🔥".last(), "日本"))
        assertFalse(sticks(' ', "And"))
        assertFalse(sticks(null, "And"))
        assertFalse(sticks('a', ", and"))
        assertFalse(sticks('。', "日本"))
        assertFalse(sticks('a', ""))
    }
}
