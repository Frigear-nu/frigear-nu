package nu.frigear.sysgear

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission

/**
 * `SysgearSms`, the app's own plugin (TypeScript side: `app/utils/sysgear-native.ts`). Registered in [MainActivity].
 * `checkPermissions` / `requestPermissions` come from Capacitor with the aliases below.
 */
@CapacitorPlugin(
    name = "SysgearSms",
    permissions = [
        Permission(alias = "sms", strings = [Manifest.permission.SEND_SMS, Manifest.permission.RECEIVE_SMS]),
        Permission(alias = "phone", strings = [Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_PHONE_NUMBERS]),
        Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS]),
    ],
)
class SysgearSmsPlugin : Plugin() {
    /** A "Sign in as admin" is open: a resume without the callback means it was closed. */
    private var authOpen = false

    /**
     * "Sign in as admin" in a private browser session that keeps no cookies: an ephemeral Custom Tab where the browser
     * supports it (Chrome 136+), else [AuthWebViewActivity], which clears its cookies before and after. The redirect
     * comes back as a deep link (`@capacitor/app`'s `appUrlOpen`); `@frigear-nu/auth` uses this through
     * `app/utils/ephemeral-browser.ts`, which stands in for `@capacitor/browser`.
     */
    @PluginMethod
    fun authOpen(call: PluginCall) {
        val url = call.getString("url") ?: return call.reject("url is required")
        val scheme = call.getString("callbackScheme") ?: return call.reject("callbackScheme is required")
        val activity = activity ?: return call.reject("no activity")
        activity.runOnUiThread {
            try {
                val browser = CustomTabsClient.getPackageName(context, null)
                if (browser != null && CustomTabsClient.isEphemeralBrowsingSupported(context, browser)) {
                    val tab = CustomTabsIntent.Builder().setEphemeralBrowsingEnabled(true).build()
                    tab.intent.setPackage(browser)
                    tab.launchUrl(activity, Uri.parse(url))
                } else {
                    activity.startActivity(
                        Intent(activity, AuthWebViewActivity::class.java)
                            .putExtra(AuthWebViewActivity.EXTRA_URL, url)
                            .putExtra(AuthWebViewActivity.EXTRA_SCHEME, scheme),
                    )
                }
                authOpen = true
                call.resolve()
            } catch (error: Exception) {
                call.reject(error.message ?: "could not open the sign-in", error)
            }
        }
    }

    @PluginMethod
    fun authClose(call: PluginCall) {
        authOpen = false
        call.resolve()
    }

    override fun handleOnResume() {
        super.handleOnResume()
        if (!authOpen) return
        // The callback deep link arrives right around the resume; auth closes the sign-in once it has it.
        Handler(Looper.getMainLooper()).postDelayed({
            if (authOpen) {
                authOpen = false
                notifyListeners("browserFinished", JSObject())
            }
        }, 2_000)
    }

    @PluginMethod
    fun listLines(call: PluginCall) {
        call.resolve(JSObject().put("lines", JSArray(SimLines.list(context).toString())))
    }

    @PluginMethod
    fun startGateway(call: PluginCall) {
        val server = call.getString("server")
        val token = call.getString("token")
        if (server.isNullOrBlank() || token.isNullOrBlank()) return call.reject("server and token are required")
        if (!server.startsWith("https://") && !server.startsWith("http://")) return call.reject("server must be an http(s) URL")
        GatewayStore.saveConfig(context, server, token, call.getInt("intervalSeconds") ?: 20)
        SmsGatewayService.start(context)
        call.resolve()
    }

    @PluginMethod
    fun stopGateway(call: PluginCall) {
        SmsGatewayService.stop(context)
        GatewayStore.clear(context)
        call.resolve()
    }

    @PluginMethod
    fun wake(call: PluginCall) {
        if (SmsGatewayService.running) SmsGatewayService.wake(context)
        else if (GatewayStore.config(context) != null) SmsGatewayService.start(context)
        call.resolve()
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        call.resolve(JSObject.fromJSONObject(GatewayStore.status(context, SmsGatewayService.running)))
    }

    /** Assisted send: the SMS app's compose screen, filled in. Android cannot tell whether it was sent. */
    @PluginMethod
    fun compose(call: PluginCall) {
        val to = call.getString("to") ?: return call.reject("to is required")
        val body = call.getString("body") ?: ""
        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(to)))
            .putExtra("sms_body", body)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("result", "unknown"))
        } catch (error: Exception) {
            call.resolve(JSObject().put("result", "failed"))
        }
    }
}
