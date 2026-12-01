package nu.frigear.sysgear

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * "Sign in as admin" on a phone whose browser has no ephemeral Custom Tabs: the website's sign-in in a WebView of the
 * app, with every cookie cleared before and after, so an admin's website session never stays on the
 * shared phone. The OAuth redirect (`nu.frigear.sysgear:/auth/callback?…`) goes to [MainActivity] as a deep link,
 * where `@frigear-nu/auth` completes the sign-in. The app's own WebView keeps no cookies of its own (bearer tokens).
 */
class AuthWebViewActivity : Activity() {
    companion object {
        const val EXTRA_URL = "url"
        const val EXTRA_SCHEME = "scheme"
    }

    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val url = intent.getStringExtra(EXTRA_URL)
        val scheme = intent.getStringExtra(EXTRA_SCHEME)
        if (url == null || scheme == null) return finish()
        forgetWebSessions()
        webView = WebView(this)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val target = request.url
                if (target.scheme != scheme) return false
                deliver(target)
                return true
            }
        }
        setContentView(webView)
        webView.loadUrl(url)
    }

    private fun deliver(callback: Uri) {
        startActivity(Intent(Intent.ACTION_VIEW, callback, this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP))
        finish()
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.destroy()
        }
        forgetWebSessions()
        super.onDestroy()
    }

    private fun forgetWebSessions() {
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
    }
}
