package nu.frigear.sysgear

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.telephony.SmsManager
import org.json.JSONObject

/**
 * What became of a sent text (the PendingIntents of [SimLines.send]): queued as a result for the server
 * (`POST /api/sms/device/outbox/:id/result`) and delivered by the gateway service right away, or on its next round
 * when offline. A lost "sent" would let the server re-queue the message and send it twice, so results are never dropped.
 */
class SmsResultReceiver : BroadcastReceiver() {
    companion object {
        const val ACTION_SENT = "nu.frigear.sysgear.SMS_SENT"
        const val ACTION_DELIVERED = "nu.frigear.sysgear.SMS_DELIVERED"

        fun errorName(code: Int): String = when (code) {
            SmsManager.RESULT_ERROR_GENERIC_FAILURE -> "generic_failure"
            SmsManager.RESULT_ERROR_NO_SERVICE -> "no_service"
            SmsManager.RESULT_ERROR_NULL_PDU -> "null_pdu"
            SmsManager.RESULT_ERROR_RADIO_OFF -> "radio_off"
            SmsManager.RESULT_ERROR_LIMIT_EXCEEDED -> "limit_exceeded"
            SmsManager.RESULT_ERROR_SHORT_CODE_NOT_ALLOWED -> "short_code_not_allowed"
            SmsManager.RESULT_ERROR_SHORT_CODE_NEVER_ALLOWED -> "short_code_never_allowed"
            else -> "error_$code"
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        val to = intent.getStringExtra("to") ?: ""
        val subscriptionId = intent.getIntExtra("subscriptionId", -1)
        val body = when (intent.action) {
            ACTION_SENT -> if (resultCode == Activity.RESULT_OK) {
                GatewayStore.recordLine(context, subscriptionId, "lastSent", to)
                JSONObject().put("status", "sent")
            } else {
                JSONObject().put("status", "failed").put("error", errorName(resultCode))
            }
            // The delivery report only comes when the network sends one; its absence is not a failure.
            ACTION_DELIVERED -> if (resultCode == Activity.RESULT_OK) JSONObject().put("status", "delivered") else return
            else -> return
        }
        GatewayStore.enqueue(context, "result:$id:${body.getString("status")}", GatewayApi.result(id), body)
        SmsGatewayService.wake(context)
    }
}
