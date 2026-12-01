package nu.frigear.sysgear

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import org.json.JSONObject
import java.security.MessageDigest
import java.time.Instant

/**
 * A text the phone received (`SMS_RECEIVED`, delivered to every app with RECEIVE_SMS, not only the default SMS app),
 * with the SIM it came in on. Queued for `POST /api/sms/device/inbound` and sent by the gateway service at once, or
 * when the phone is online again. `externalId` is a hash of sender, time and text, so a retry is stored once.
 */
class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        if (GatewayStore.config(context) == null) return
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
        if (messages.isEmpty()) return
        val subscriptionId = intent.getIntExtra("android.telephony.extra.SUBSCRIPTION_INDEX", intent.getIntExtra("subscription", -1))

        // One broadcast is one message, possibly in several parts; group by sender to be safe.
        for ((from, parts) in messages.filterNotNull().groupBy { it.displayOriginatingAddress ?: it.originatingAddress ?: "" }) {
            if (from.isBlank()) continue
            val text = parts.joinToString("") { it.displayMessageBody ?: it.messageBody ?: "" }
            val timestamp = parts.first().timestampMillis
            val externalId = sha256("$from|$timestamp|$text").take(40)
            val body = JSONObject()
                .put("from", from)
                .put("body", text)
                .put("externalId", externalId)
                .put("receivedAt", Instant.ofEpochMilli(timestamp).toString())
            if (subscriptionId >= 0) body.put("subscriptionId", subscriptionId)
            GatewayStore.enqueue(context, "inbound:$externalId", GatewayApi.INBOUND, body)
            GatewayStore.recordLine(context, subscriptionId, "lastReceived", from)
        }
        SmsGatewayService.wake(context)
    }

    private fun sha256(value: String): String =
        MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
}
