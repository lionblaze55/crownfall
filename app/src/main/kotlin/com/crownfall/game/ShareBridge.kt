/*
 * Opens Android's share sheet for the invite link. A WebView has no navigator.share, so the page calls
 * window.AndroidShare instead (shareInvite in src/ui.js).
 */
package com.crownfall.game

import android.app.Activity
import android.content.Intent
import android.webkit.JavascriptInterface

class ShareBridge(private val activity: Activity) {
    @JavascriptInterface
    fun share(text: String) {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        activity.runOnUiThread { runCatching { activity.startActivity(Intent.createChooser(send, null)) } }
    }
}
