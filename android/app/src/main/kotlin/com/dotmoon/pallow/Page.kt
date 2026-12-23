package com.dotmoon.pallow

import android.Manifest.permission.RECORD_AUDIO
import android.annotation.SuppressLint
import android.graphics.Color
import android.webkit.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.Base64

/** One of the pages the computer shows too, with a phone's layout. It only ever loads our own files. */
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor")
class Page(private val host: Host, name: String, facts: JSONObject, private val gone: () -> Unit) : WebView(host.context) {
    private val facts = facts.toString()

    inner class Native {
        /** What the page has to know before it draws anything. */
        @JavascriptInterface fun facts() = this@Page.facts

        @JavascriptInterface fun call(id: Int, name: String, args: String) {
            Pallow.scope.launch {
                val (worked, value) = try {
                    true to Pallow.invoke(host, name, JSONObject(args))
                } catch (e: Problem) { false to e.text }
                catch (e: CancellationException) { false to "stopped" }
                catch (e: JSONException) { false to "I couldn’t read that." }
                catch (e: IOException) { false to "This phone is out of space." }
                val result = when (value) {
                    null, is Unit -> "null"
                    is ByteArray -> JSONObject().put("bytes64", Base64.getEncoder().encodeToString(value)).toString()
                    is JSONObject, is JSONArray -> value.toString()
                    else -> JSONObject.quote(value.toString())
                }
                evaluateJavascript("phoneReply($id,$worked,$result)", null)
            }
        }
    }

    init {
        setBackgroundColor(Color.TRANSPARENT)
        overScrollMode = OVER_SCROLL_NEVER
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        settings.apply {
            javaScriptEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
            useWideViewPort = true
            cacheMode = WebSettings.LOAD_NO_CACHE
        }
        // The pretend server of the test has no certificate.
        if (BuildConfig.DEBUG) settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        addJavascriptInterface(Native(), "Native")
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = if (request.url.host == HOME) file(request.url.path.orEmpty().trimStart('/')) else nothing()
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { gone(); return true }
        }
        webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                val mic = request.resources.filter { it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }
                if (mic.isNotEmpty() && request.origin.host == HOME && Pallow.may(RECORD_AUDIO)) request.grant(mic.toTypedArray()) else request.deny()
            }
        }
        loadUrl("https://$HOME/$name.html")
    }

    fun tell(event: String, value: Any? = null) = evaluateJavascript("window.phoneEvent?.('$event',${if (value is String) JSONObject.quote(value) else value ?: "null"})", null)

    private fun nothing() = WebResourceResponse("text/plain", null, 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    private fun file(name: String): WebResourceResponse {
        val kind = KINDS[name.substringAfterLast('.')] ?: return nothing()
        val stream = try { context.assets.open(name) } catch (_: IOException) { return nothing() }
        val body = if (!name.endsWith(".html")) stream else {
            val head = "<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1,user-scalable=no,viewport-fit=cover\"><script src=\"phone.js\"></script>"
            ByteArrayInputStream(String(stream.use { it.readBytes() }).replace("<meta charset=\"utf-8\">", head).replaceFirst("<div class=\"", "<link rel=\"stylesheet\" href=\"phone.css\"><div class=\"").toByteArray())
        }
        return WebResourceResponse(kind, if (kind.startsWith("text")) "utf-8" else null, 200, "OK", mapOf("Content-Security-Policy" to RULES, "Cache-Control" to "no-store"), body)
    }

    private companion object {
        /** A made-up address that can never exist on the internet. Requests to it are answered from inside the app. */
        const val HOME = "pallow.invalid"
        val RULES = "default-src 'self'; connect-src 'self' wss://generativelanguage.googleapis.com${if (BuildConfig.DEBUG) " ws://10.0.2.2:*" else ""}; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'"
        val KINDS = mapOf("html" to "text/html", "js" to "text/javascript", "css" to "text/css", "woff2" to "font/woff2", "webp" to "image/webp", "jpg" to "image/jpeg", "mp3" to "audio/mpeg")
    }
}
