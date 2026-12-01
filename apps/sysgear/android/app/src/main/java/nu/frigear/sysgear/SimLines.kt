package nu.frigear.sysgear

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

/** The phone's SIM lines and sending from one of them. */
object SimLines {
    private fun granted(context: Context, permission: String) =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    /** `[{ subscriptionId, number, carrier, slot }]`; empty without READ_PHONE_STATE. */
    @SuppressLint("MissingPermission")
    fun list(context: Context): JSONArray {
        val result = JSONArray()
        if (!granted(context, Manifest.permission.READ_PHONE_STATE)) return result
        val manager = context.getSystemService(SubscriptionManager::class.java) ?: return result
        val infos = try {
            manager.activeSubscriptionInfoList ?: emptyList()
        } catch (_: SecurityException) {
            emptyList()
        }
        for (info in infos) {
            val id = info.subscriptionId
            val number = try {
                when {
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && granted(context, Manifest.permission.READ_PHONE_NUMBERS) -> manager.getPhoneNumber(id)
                    Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU -> @Suppress("DEPRECATION") info.number
                    else -> null
                }
            } catch (_: SecurityException) {
                null
            }
            result.put(JSONObject()
                .put("subscriptionId", id)
                .put("number", number?.takeIf { it.isNotBlank() } ?: JSONObject.NULL)
                .put("carrier", info.carrierName?.toString()?.takeIf { it.isNotBlank() } ?: JSONObject.NULL)
                .put("slot", info.simSlotIndex))
        }
        return result
    }

    private fun smsManager(context: Context, subscriptionId: Int): SmsManager {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val base = context.getSystemService(SmsManager::class.java)
            return if (subscriptionId >= 0) base.createForSubscriptionId(subscriptionId) else base
        }
        @Suppress("DEPRECATION")
        return if (subscriptionId >= 0) SmsManager.getSmsManagerForSubscriptionId(subscriptionId) else SmsManager.getDefault()
    }

    /**
     * Sends a claimed outbox message from the SIM `subscriptionId` (the default SIM when it is negative). The result
     * comes back to [SmsResultReceiver] (sent, then delivered). A long text goes as a multipart SMS; its last part
     * carries the result intents.
     */
    fun send(context: Context, id: String, to: String, body: String, subscriptionId: Int) {
        val manager = smsManager(context, subscriptionId)
        val parts = manager.divideMessage(body)
        val sent = resultIntent(context, SmsResultReceiver.ACTION_SENT, id, to, subscriptionId)
        val delivered = resultIntent(context, SmsResultReceiver.ACTION_DELIVERED, id, to, subscriptionId)
        if (parts.size <= 1) {
            manager.sendTextMessage(to, null, body, sent, delivered)
            return
        }
        val sentList = ArrayList<PendingIntent?>(parts.map { null })
        val deliveredList = ArrayList<PendingIntent?>(parts.map { null })
        sentList[parts.size - 1] = sent
        deliveredList[parts.size - 1] = delivered
        manager.sendMultipartTextMessage(to, null, parts, sentList, deliveredList)
    }

    private fun resultIntent(context: Context, action: String, id: String, to: String, subscriptionId: Int): PendingIntent {
        val intent = Intent(context, SmsResultReceiver::class.java)
            .setAction(action)
            .putExtra("id", id)
            .putExtra("to", to)
            .putExtra("subscriptionId", subscriptionId)
        // One request code per message and action, so the extras of one message never replace another's.
        val requestCode = (id + action).hashCode()
        return PendingIntent.getBroadcast(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
