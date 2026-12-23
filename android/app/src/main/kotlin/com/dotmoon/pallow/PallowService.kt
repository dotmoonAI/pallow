package com.dotmoon.pallow

import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.annotation.TargetApi
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.PixelFormat
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.*
import android.view.WindowManager.LayoutParams
import android.view.WindowManager.LayoutParams.*
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.FrameLayout
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

/** Where the text goes: what is selected there, and the letter in front of it. */
class Spot(val selected: String?, val before: Char?)

/**
 * Comes along when the keyboard opens: two bars, just above it. Two windows make them. One draws and never
 * catches a touch, the other is invisible, only as big as the bars, and catches yours.
 */
class PallowService : AccessibilityService(), Host {
    override val context: Context get() = this
    private val windowing by lazy { getSystemService(WindowManager::class.java) }
    private val density get() = resources.displayMetrics.density
    private var page: Page? = null
    private var stage: FrameLayout? = null
    private var hand: View? = null
    private val stageAt = params(FLAG_NOT_TOUCHABLE)
    private val handAt = params(FLAG_NOT_TOUCH_MODAL)
    /** The keyboard is there and there is something to write in. */
    private var up = false
    private var talking = false
    /** Flung away, until the keyboard opens again. */
    private var dismissed = false
    private var checking: Job? = null
    private var resting: Job? = null

    override fun onServiceConnected() { now = this; Pallow.scope.launch { Pallow.net.warm() }; check(); MainActivity.now?.permitted() }
    override fun onUnbind(intent: Intent?): Boolean { leave(); return false }
    override fun onDestroy() { leave(); super.onDestroy() }
    private fun leave() { if (now == this) now = null; vanish() }
    override fun onInterrupt() {}
    override fun onAccessibilityEvent(event: AccessibilityEvent) = check()
    override fun onConfigurationChanged(new: Configuration) { super.onConfigurationChanged(new); if (!talking) { vanish(); up = false }; check() }

    /** Looks at once, and again when the keyboard has stopped moving. */
    private fun check() {
        checking?.cancel()
        checking = Pallow.scope.launch { delay(30); look(); delay(260); look() }
    }
    private fun look() {
        val keyboard = windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD }?.let { w -> Rect().also(w::getBoundsInScreen) }?.takeIf { it.height() > 90 * density }
        if (keyboard == null) dismissed = false
        val field = if (keyboard == null) null else findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        val should = keyboard != null && !dismissed && Pallow.ready && field?.isPassword != true
        if (should) place(keyboard!!, field?.let { f -> Rect().also(f::getBoundsInScreen) })
        if (should == up) return
        up = should
        if (up) resting?.cancel()
        page?.tell("keyboard", JSONObject().put("up", up).put("dark", dark()))
    }
    private fun dark() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    private fun params(more: Int) = LayoutParams(0, 0, TYPE_ACCESSIBILITY_OVERLAY, more or FLAG_NOT_FOCUSABLE or FLAG_LAYOUT_IN_SCREEN or FLAG_LAYOUT_NO_LIMITS or FLAG_HARDWARE_ACCELERATED, PixelFormat.TRANSLUCENT).apply {
        gravity = Gravity.TOP or Gravity.LEFT
        layoutInDisplayCutoutMode = LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        fitInsetsTypes = 0
        title = "Pallow"
    }

    /** Above the keyboard. When you write right on top of it, as in a chat, then above that too: the send button is there. */
    private fun place(keyboard: Rect, field: Rect?) {
        val near = field != null && field.top < keyboard.top && keyboard.top - field.bottom < 130 * density && keyboard.top - field.top < 260 * density
        val floor = if (near) field!!.top else keyboard.top
        stageAt.width = windowing.currentWindowMetrics.bounds.width()
        stageAt.height = (HIGH * density).toInt()
        stageAt.y = (floor - stageAt.height).coerceAtLeast(0)
        if (stage == null) appear() else windowing.updateViewLayout(stage, stageAt)
        moveHand()
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun appear() {
        val stage = FrameLayout(this).apply { importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS }
        val page = Page(this, "pill", JSONObject().put("up", true).put("dark", dark())) { vanish(); up = false; check() }
        stage.addView(page, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        windowing.addView(stage, stageAt)
        this.stage = stage
        this.page = page
        hand = View(this).apply {
            contentDescription = getString(R.string.name)
            var x = 0f; var y = 0f; var holding = false; var waiting: Job? = null
            setOnTouchListener { view, e ->
                val dx = (e.rawX - x) / density; val dy = (e.rawY - y) / density
                val flung = abs(dx) > FLING || abs(dy) > FLING
                when (e.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        x = e.rawX; y = e.rawY; holding = false
                        if (!talking) {
                            page.tell("arm")
                            Pallow.scope.launch { Pallow.net.warm() }
                            // Holding it while you talk works too. Then letting go is the end.
                            waiting = Pallow.scope.launch { delay(HOLD); if (!talking) { holding = true; toggle() } }
                        }
                    }
                    MotionEvent.ACTION_MOVE -> { if (abs(dx) > 14 || abs(dy) > 14) waiting?.cancel(); page.tell("pull", JSONArray(listOf(dx.toDouble(), dy.toDouble()))) }
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                        waiting?.cancel()
                        page.tell("pull", JSONArray(listOf(0, 0)))
                        when {
                            flung -> fling()
                            // When the phone stutters a quick tap looks long. The finger's own clock knows better.
                            holding -> if (talking && e.eventTime - e.downTime >= HOLD) toggle()
                            e.actionMasked == MotionEvent.ACTION_UP -> view.performClick()
                            !talking -> page.tell("disarm")
                        }
                    }
                }
                true
            }
            setOnClickListener { toggle() }
        }
    }

    private fun toggle() {
        if (!Pallow.ready) return
        hand?.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
        if (talking) { talking = false; page?.tell("finish"); return }
        talking = true
        known = null
        page?.tell("start", JSONObject().put("mic", "").put("blends", true).put("take", ++takes))
        page?.tell("here", JSONObject().put("x", JSONObject.NULL).put("above", true).put("dark", dark()))
        MainActivity.now?.tell("talking", true)
    }
    /** Flung off: while you talk it means never mind, and otherwise not now. */
    private fun fling() {
        if (talking) { talking = false; page?.tell("cancel"); MainActivity.now?.tell("talking", false); return }
        dismissed = true; up = false
        page?.tell("disarm")
        page?.tell("keyboard", JSONObject().put("up", false).put("dark", dark()))
    }

    /** The page says where the pill is, in its own units. */
    fun touch(at: JSONArray) {
        val (x, y) = at.getDouble(0) * density to at.getDouble(1) * density
        val (w, h) = at.getDouble(2) * density to at.getDouble(3) * density
        val more = 6 * density
        glass = if (w < 1) null else Rect((x - more).toInt(), (y - more).toInt(), (x + w + more).toInt(), (y + h + more).toInt())
        moveHand()
    }
    private var glass: Rect? = null
    private fun moveHand() {
        val hand = hand ?: return
        val at = glass
        if (at == null) { if (hand.isAttachedToWindow) windowing.removeViewImmediate(hand); return }
        handAt.x = at.left; handAt.y = stageAt.y + at.top; handAt.width = at.width(); handAt.height = at.height()
        if (hand.isAttachedToWindow) windowing.updateViewLayout(hand, handAt) else if (hand.parent == null) windowing.addView(hand, handAt)
    }

    private var takes = 0
    /** A take is over. If you are already in the next one, that one goes on. */
    fun over(take: Int) { if (talking && take != takes) return; talking = false; MainActivity.now?.tell("talking", false) }
    /** Nothing to see. It waits a while in case the keyboard comes back, and then gives the memory back. */
    fun gone() {
        glass = null
        moveHand()
        resting?.cancel()
        resting = Pallow.scope.launch { delay(180_000); if (!up && !talking) vanish() }
    }
    private fun vanish() {
        resting?.cancel()
        listOfNotNull(hand, stage).forEach { if (it.isAttachedToWindow || it.parent != null) windowing.removeViewImmediate(it) }
        page?.destroy()
        page = null; stage = null; hand = null; glass = null; talking = false
    }

    // ---------- the box you write in ----------

    private var known: Spot? = null
    /** From Android 13 on it can write the way a keyboard does. */
    private val direct get() = Build.VERSION.SDK_INT >= 33 && !(BuildConfig.DEBUG && getFileStreamPath("old").exists())
    private fun box() = findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.takeIf { it.isEditable && !it.isPassword }

    @TargetApi(33)
    /** Looked up once a take, before anything in the box changes. */
    suspend fun spot(): Spot = known ?: withContext(Dispatchers.IO) {
        var text: CharSequence? = null
        var from = -1; var to = -1
        if (direct) inputMethod?.currentInputConnection?.getSurroundingText(8000, 8000, 0)?.let { text = it.text; from = it.selectionStart; to = it.selectionEnd }
        if (text == null) box()?.takeIf { !it.isShowingHintText }?.let { text = it.text; from = it.textSelectionStart; to = it.textSelectionEnd }
        val all = text
        if (all == null || from < 0 || to < 0 || maxOf(from, to) > all.length) Spot(null, null)
        else minOf(from, to).let { start -> Spot(all.substring(start, maxOf(from, to)).ifBlank { null }, all.getOrNull(start - 1)) }
    }.also { known = it }

    @TargetApi(33)
    suspend fun insert(said: String) {
        val spot = spot()
        val text = if (spot.selected == null && sticks(spot.before, said)) " $said" else said
        // What you say next comes after this.
        known = Spot(null, text.lastOrNull())
        if (direct) inputMethod?.takeIf { it.currentInputStarted }?.currentInputConnection?.let { it.commitText(text, 1, null); return }
        val box = box()
        if (box != null) {
            val old = if (box.isShowingHintText) "" else box.text?.toString().orEmpty()
            val start = minOf(box.textSelectionStart, box.textSelectionEnd).let { if (it in 0..old.length) it else old.length }
            val end = maxOf(box.textSelectionStart, box.textSelectionEnd).let { if (it in start..old.length) it else start }
            val whole = old.replaceRange(start, end, text)
            if (box.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, whole) })) {
                box.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, Bundle().apply { putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, start + text.length); putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, start + text.length) })
                return
            }
        }
        // Your words are never lost.
        getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Pallow", said))
        throw Problem("Copied. Paste it where you want")
    }

    companion object {
        var now: PallowService? = null; private set
        private const val HIGH = 92
        private const val FLING = 56
        private const val HOLD = 320L

        /** Whether this text would run into the letter in front of it. Languages without spaces don't need one. */
        fun sticks(before: Char?, text: String): Boolean {
            fun spaced(c: Char) = c.code !in 0x0e00..0x0eff && c.code !in 0x1000..0x109f && c.code !in 0x1780..0x17ff && c.code !in 0x3000..0x9fff && c.code !in 0xff00..0xffef
            val first = text.firstOrNull() ?: return false
            // An emoji is two halves here, and may end in the sign that makes it colorful.
            val emoji = before != null && (before.isLowSurrogate() || before.code in 0x2600..0x27bf || before == '\uFE0F')
            return before != null && (before.isLetterOrDigit() || emoji || before in ".,!?;:)]}…%") && spaced(before) && first.isLetterOrDigit() && spaced(first)
        }
    }
}
