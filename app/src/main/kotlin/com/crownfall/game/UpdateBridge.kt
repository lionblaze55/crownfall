/*
 * Connects the updater to the page. The page calls check() and install() on window.AndroidUpdate;
 * the answers go back to Updates.on*() in src/updates.js, which has the popup and the settings.
 */
package com.crownfall.game

import android.content.Context
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.util.concurrent.Executors

class UpdateBridge(private val ctx: Context, private val web: WebView) {
    /** One background thread, so a check and a download never run at the same time. */
    private val worker = Executors.newSingleThreadExecutor()

    /** The release the last check found. install() uses it, so the page can't choose what gets installed. */
    @Volatile
    private var found: AppUpdater.Release? = null

    /**
     * Asks GitHub for a newer version. [manual] is true when the player tapped "Check now", and is
     * passed back so the page knows whether to mention that there's nothing new.
     */
    @JavascriptInterface
    fun check(manual: Boolean) {
        worker.execute {
            runCatching { AppUpdater.latest()?.takeIf { AppUpdater.isNewer(it.version, AppUpdater.installedVersion(ctx)) } }
                .onSuccess { release ->
                    found = release
                    val json = release?.let { JSONObject().put("version", it.version).put("notes", it.notes).put("size", it.size) }
                    tell("onChecked", json ?: JSONObject.NULL, manual)
                }
                .onFailure { tell("onCheckFailed", manual) }
        }
    }

    /** Downloads the release that was found and opens the installer. */
    @JavascriptInterface
    fun install() {
        val release = found ?: return
        worker.execute {
            runCatching {
                val apk = AppUpdater.download(ctx, release) { tell("onProgress", it) }
                AppUpdater.install(ctx, apk)
            }.onSuccess { tell("onInstalling") }.onFailure { tell("onInstallFailed") }
        }
    }

    /** Calls a function of the page's Updates object. Arguments are JSON, so notes can't break out of the call. */
    private fun tell(function: String, vararg args: Any) {
        val list = args.joinToString(", ") { if (it is String) JSONObject.quote(it) else it.toString() }
        web.post { web.evaluateJavascript("Updates.$function($list)", null) }
    }
}
