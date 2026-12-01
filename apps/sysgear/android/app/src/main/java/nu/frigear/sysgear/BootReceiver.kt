package nu.frigear.sysgear

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Starts the gateway again after a reboot or an app update, when the phone is paired. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            // Not LOCKED_BOOT_COMPLETED: the stored token is in credential-encrypted storage, readable after unlock.
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
                if (GatewayStore.config(context) != null) SmsGatewayService.start(context)
            }
        }
    }
}
