package nu.frigear.sysgear

import android.Manifest
import android.content.Intent
import android.net.Uri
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
