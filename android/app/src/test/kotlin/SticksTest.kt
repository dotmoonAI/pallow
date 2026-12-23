import com.dotmoon.pallow.PallowService.Companion.sticks
import org.junit.Assert.*
import org.junit.Test

class SticksTest {
    @Test fun aSentenceDoesNotStickToTheLastOne() {
        assertTrue(sticks('.', "And tell Marcus."))
        assertTrue(sticks('a', "9 horas"))
        assertFalse(sticks(' ', "And"))
        assertFalse(sticks(null, "And"))
        assertFalse(sticks('a', ", and"))
        assertFalse(sticks('。', "日本"))
        assertFalse(sticks('a', ""))
    }
}
