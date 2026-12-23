import com.dotmoon.pallow.PallowService.Companion.sticks
import org.junit.Assert.*
import org.junit.Test

class SticksTest {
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
