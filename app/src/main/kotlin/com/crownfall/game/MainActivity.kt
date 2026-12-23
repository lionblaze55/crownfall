/*
 * The app's only screen: a full-screen WebView showing the game (assets/index.html, built from src/).
 *
 * The page talks to Android through three objects it finds on `window`:
 *   AndroidLan     sockets for games on the same Wi-Fi (LanBridge.kt)
 *   AndroidUpdate  the updater (UpdateBridge.kt)
 *   AndroidShare   the share sheet for invites (ShareBridge.kt)
 */
package com.crownfall.game

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

class MainActivity : Activity() {
    private var web: WebView? = null
    private val lan = LanBridge(quit = { runOnUiThread { finish() } })

    // JavaScript is the whole point here, and only our own bundled page is ever loaded.
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val view = WebView(this)
        web = view
        view.setBackgroundColor(BACKGROUND)
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true // saves live in the page's localStorage
            mediaPlaybackRequiresUserGesture = false
            textZoom = 100 // a large system font would break the layout
        }
        view.webChromeClient = WebChromeClient()
        view.webViewClient = GameClient()
        view.addJavascriptInterface(lan, "AndroidLan")
        view.addJavascriptInterface(ShareBridge(this), "AndroidShare")
        view.addJavascriptInterface(UpdateBridge(applicationContext, view), "AndroidUpdate")
        view.loadUrl("file:///android_asset/index.html")
        setContentView(view)
    }

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        web?.onResume()
    }

    override fun onPause() {
        web?.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        lan.close()
        web?.destroy()
        web = null
        super.onDestroy()
    }

    /** The keyboard and dialogs bring the system bars back; hide them again afterwards. */
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    /** The page decides what Back does: close a dialog, pause the battle or go up a screen. */
    @Deprecated("Still the simplest way on every Android version we support")
    override fun onBackPressed() {
        web?.evaluateJavascript("window.__back && window.__back()", null)
    }

    @Suppress("DEPRECATION") // the replacement needs Android 11
    private fun hideSystemBars() {
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
            View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
    }

    private inner class GameClient : WebViewClient() {
        /** Links (GitHub, Ko-fi) open in the browser, so the game page itself never navigates away. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.url.scheme == "https") {
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(request.url.toString()))) }
            }
            return true
        }

        /** Android can kill the page's process when memory runs out. Start over instead of crashing. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate()
            return true
        }
    }

    private companion object {
        /** Shown for the moment before the page has loaded; --ink in shell.html. */
        const val BACKGROUND = 0xff1b1830.toInt()
    }
}
