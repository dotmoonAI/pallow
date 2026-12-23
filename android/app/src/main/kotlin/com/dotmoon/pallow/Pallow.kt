package com.dotmoon.pallow

import android.Manifest.permission.RECORD_AUDIO
import android.app.Application
import android.content.*
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.Base64
import java.util.Locale

class PallowApp : Application() { override fun onCreate() { super.onCreate(); Pallow.begin(this) } }

/** What a page runs in: the app's own window, or the pill over the keyboard. */
interface Host { val context: Context }

/** What the pages can ask for, the same commands as on a computer. */
object Pallow {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    lateinit var app: Application private set
    lateinit var net: Net private set
    private val file by lazy { File(app.filesDir, "settings.json") }
    private val settings by lazy {
        val all = JSONObject().put("key", "").put("mic", "").put("language", "").put("words", JSONArray()).put("met", false)
        val saved = try { JSONObject(file.readText()) } catch (_: IOException) { JSONObject() } catch (_: JSONException) { JSONObject() }
        for (name in all.keys().asSequence().toList()) if (saved.has(name)) all.put(name, saved.get(name))
        all
    }
    val portuguese get() = Locale.getDefault().language == "pt"

    fun begin(app: Application) {
        this.app = app
        net = Net(BuildConfig.SERVER, BuildConfig.KEY, File(app.filesDir, "session"), ::browse, ::landing)
    }
    fun may(permission: String) = app.checkSelfPermission(permission) == PERMISSION_GRANTED
    /** Signed in and able to hear: then the bars can come. */
    val ready get() = net.saved() != null && may(RECORD_AUDIO)
    fun allowed(): JSONObject = JSONObject().put("mic", may(RECORD_AUDIO)).put("keyboard", PallowService.now != null)

    suspend fun invoke(host: Host, name: String, a: JSONObject): Any? = when (name) {
        "start" -> start()
        "left" -> net.ask(JSONObject())
        "sign_in" -> net.signIn(a.getString("provider")).json()
        "sign_out" -> net.signOut()
        "set" -> { if (!settings.has(a.getString("name"))) throw Problem("unknown setting"); settings.put(a.getString("name"), a.get("value")); file.writeText(settings.toString()) }
        "allow" -> allow(host, a.getString("what"))
        "keyboard" -> (host as? MainActivity)?.keyboard()
        "close_settings" -> (host as? MainActivity)?.moveTaskToBack(true)
        "newest" -> net.newest()
        // Android puts it in place itself, after asking you.
        "renew" -> browse("${Net.RELEASES}/Pallow.apk")
        "door" -> net.ask(JSONObject().put("take", a.getString("take")).put("language", settings.getString("language")).put("words", settings.getJSONArray("words")).putOpt("selected", PallowService.now?.spot()?.selected))
        "insert" -> PallowService.now?.insert(a.getString("text"))
        "over" -> PallowService.now?.over(a.getInt("take"))
        "rest" -> PallowService.now?.gone()
        "touch" -> PallowService.now?.touch(a.getJSONArray("at"))
        // These have no meaning on a phone.
        "shown", "here", "level", "shape", "forget_learning" -> null
        else -> throw Problem("unknown command $name")
    }

    private suspend fun start(): JSONObject {
        val all = JSONObject().put("settings", JSONObject(settings.toString())).put("portuguese", portuguese).put("autostart", true).put("version", BuildConfig.VERSION_NAME).put("allowed", allowed())
        return try { all.put("user", net.restore()?.json() ?: JSONObject.NULL) }
        // Offline is no reason to ask who you are.
        catch (e: Problem) { all.put("user", net.saved()?.json() ?: JSONObject.NULL).put("error", e.text) }
    }

    private fun allow(host: Host, what: String) = when (what) {
        "mic" -> (host as? MainActivity)?.askForMic()
        "keyboard" -> {
            // Lands on Pallow's row, and lights it up where the phone knows how.
            val us = "${app.packageName}/${PallowService::class.java.name}"
            host.context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).putExtra(":settings:fragment_args_key", us).putExtra(":settings:show_fragment_args", Bundle().apply { putString(":settings:fragment_args_key", us) }))
        }
        else -> host.context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", app.packageName, null)))
    }

    private fun browse(link: String) = try { app.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: ActivityNotFoundException) { throw Problem("This phone has no browser.") }

    /** What the browser shows after signing in. It takes you back by itself. */
    private fun landing(worked: Boolean): ByteArray {
        fun bytes(name: String) = app.assets.open(name).use { it.readBytes() }
        val (title, text) = when {
            portuguese && worked -> "Pronto, entrou." to "Voltando para o Pallow."
            portuguese -> "Não deu certo." to "Volte para o Pallow e tente de novo."
            worked -> "You’re in." to "Taking you back to Pallow."
            else -> "That didn’t work." to "Go back to Pallow and try again."
        }
        return String(bytes("landing.html"))
            .replace("{{font}}", Base64.getEncoder().encodeToString(bytes("hanken-latin.woff2")))
            .replace("{{state}}", if (worked) "in" else "out").replace("{{lang}}", if (portuguese) "pt-BR" else "en").replace("{{title}}", title).replace("{{text}}", text)
            .replace("</script>", "setTimeout(() => { location.href = 'pallow://back'; }, 1800);</script><a href=\"pallow://back\" style=\"position:fixed;inset:0\" aria-label=\"Pallow\"></a>").toByteArray()
    }
}
