package com.dotmoon.pallow

import android.Manifest.permission.RECORD_AUDIO
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.WindowInsets
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.window.OnBackInvokedDispatcher
import org.json.JSONObject

/** Pallow's own window: the introduction, and the sentence with everything you can change. */
class MainActivity : Activity(), Host {
    override val context: Context get() = this
    private var page: Page? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        now = this
        window.setDecorFitsSystemWindows(false)
        window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS }
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { page?.tell("back") }
        val insets = windowManager.currentWindowMetrics.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
        val density = resources.displayMetrics.density
        page = Page(this, "settings", JSONObject().put("top", insets.top / density).put("low", insets.bottom / density)) { page = null; finish() }.also { page ->
            // The page makes room for the keyboard itself.
            page.setOnApplyWindowInsetsListener { _, insets -> page.tell("covered", insets.getInsets(WindowInsets.Type.ime()).bottom / density); WindowInsets.CONSUMED }
            setContentView(page)
        }
    }
    @android.annotation.SuppressLint("GestureBackNavigation") @Deprecated("Android 12 and older still ask it this way") override fun onBackPressed() { page?.tell("back") }
    override fun onResume() { super.onResume(); page?.onResume(); tell("allowed", Pallow.allowed()) }
    override fun onPause() { page?.onPause(); super.onPause() }
    override fun onDestroy() { if (now == this) now = null; page?.destroy(); super.onDestroy() }
    fun tell(event: String, value: Any? = null) { page?.tell(event, value) }

    private var asked = false
    fun askForMic() {
        // Said no twice? Then Android stops asking, and only its settings can change it.
        if (asked && !shouldShowRequestPermissionRationale(RECORD_AUDIO)) return startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        asked = true
        requestPermissions(arrayOf(RECORD_AUDIO), 1)
    }
    override fun onRequestPermissionsResult(code: Int, names: Array<out String>, results: IntArray) = tell("allowed", Pallow.allowed())

    fun keyboard() { val page = page ?: return; page.requestFocus(); getSystemService(InputMethodManager::class.java).showSoftInput(page, 0) }
    /** Android just let Pallow in, so it comes back from the settings by itself. */
    fun permitted() = startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP))

    companion object { var now: MainActivity? = null; private set }
}
