package nu.frigear.sysgear

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * The SMS gateway: a foreground service (type `remoteMessaging`, no daily time limit, may start after boot) that, on
 * one background thread, every round
 * 1. delivers what is waiting (received texts, send results) to the server,
 * 2. sends a heartbeat with the SIM lines every minute,
 * 3. claims the outbox (`POST /api/sms/device/outbox/claim`) and sends each message from its SIM.
 * Rounds come every `interval` seconds (20 by default), at once after a full claim or a wake-up (push, a received
 * text, a send result), and back off up to 5 minutes while the server cannot be reached. A 401 means the phone was
 * revoked: the service stops. The same steps as the web side's `app/utils/outbox-loop.ts`.
 */
class SmsGatewayService : Service() {
    companion object {
        private const val TAG = "SysgearGateway"
        private const val CHANNEL = "sysgear_gateway"
        private const val NOTIFICATION_ID = 4711
        private const val ACTION_WAKE = "nu.frigear.sysgear.WAKE"
        private const val CLAIM_LIMIT = 10
        private const val HEARTBEAT_MS = 60_000L
        private const val MAX_BACKOFF_MS = 300_000L

        @Volatile
        var running = false
            private set

        fun start(context: Context) {
            try {
                ContextCompat.startForegroundService(context, Intent(context, SmsGatewayService::class.java))
            } catch (error: Exception) {
                Log.w(TAG, "could not start the gateway", error)
            }
        }

        /** Runs a round now. Does nothing when the gateway does not run (it is not paired or was stopped). */
        fun wake(context: Context) {
            if (!running) return
            try {
                context.startService(Intent(context, SmsGatewayService::class.java).setAction(ACTION_WAKE))
            } catch (error: Exception) {
                Log.w(TAG, "could not wake the gateway", error)
            }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, SmsGatewayService::class.java))
        }
    }

    private lateinit var executor: ScheduledExecutorService
    private var next: ScheduledFuture<*>? = null
    @Volatile private var wakeRequested = false
    private var lastHeartbeat = 0L
    private var errors = 0

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING else 0
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(), type)
        executor = Executors.newSingleThreadScheduledExecutor()
        running = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (GatewayStore.config(this) == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        wakeRequested = true
        schedule(0)
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        executor.shutdownNow()
        GatewayStore.update(this) { putBoolean("online", false) }
        super.onDestroy()
    }

    @Synchronized
    private fun schedule(delayMs: Long) {
        if (executor.isShutdown) return
        next?.cancel(false)
        next = executor.schedule({ round() }, delayMs, TimeUnit.MILLISECONDS)
    }

    private fun round() {
        wakeRequested = false
        val config = GatewayStore.config(this) ?: return stopSelf()
        val api = GatewayApi(config.server, config.token)
        var delay = config.intervalSeconds * 1000L
        try {
            flushPending(api)
            if (System.currentTimeMillis() - lastHeartbeat >= HEARTBEAT_MS) heartbeat(api)
            val items = api.claim(CLAIM_LIMIT)
            GatewayStore.update(this) { putString("lastClaimAt", GatewayStore.now()); putBoolean("online", true); remove("lastError") }
            for (i in 0 until items.length()) send(items.getJSONObject(i))
            errors = 0
            if (items.length() >= CLAIM_LIMIT) delay = 0
        } catch (error: GatewayApi.HttpError) {
            if (error.status == 401) {
                // Revoked or deleted in the admin: nothing will work until it is paired again.
                GatewayStore.update(this) { putBoolean("online", false); putString("lastError", "revoked") }
                stopSelf()
                return
            }
            delay = backoff(error, config.intervalSeconds)
        } catch (error: Exception) {
            delay = backoff(error, config.intervalSeconds)
        }
        schedule(if (wakeRequested) 0 else delay)
    }

    private fun backoff(error: Exception, intervalSeconds: Int): Long {
        errors++
        Log.w(TAG, "round failed ($errors in a row)", error)
        GatewayStore.update(this) { putBoolean("online", false); putString("lastError", error.message?.take(200) ?: error.javaClass.simpleName) }
        return minOf(intervalSeconds * 1000L * (1L shl minOf(errors, 10)), MAX_BACKOFF_MS)
    }

    private fun heartbeat(api: GatewayApi) {
        val state = api.heartbeat(SimLines.list(this))
        lastHeartbeat = System.currentTimeMillis()
        GatewayStore.update(this) { putString("lastHeartbeatAt", GatewayStore.now()); putInt("queued", state.optInt("queued", 0)) }
    }

    /** Received texts and send results the server has not taken yet, oldest first. A 4xx drops one (it will never pass). */
    private fun flushPending(api: GatewayApi) {
        for (item in GatewayStore.pending(this)) {
            val key = item.optString("key")
            try {
                api.post(item.getString("path"), item.getJSONObject("body"))
                GatewayStore.remove(this, key)
            } catch (error: GatewayApi.HttpError) {
                if (error.status == 401) throw error
                if (error.status in 400..499) GatewayStore.remove(this, key) else throw error
            }
        }
    }

    private fun send(item: org.json.JSONObject) {
        val id = item.getString("id")
        val subscriptionId = if (item.isNull("simSubscriptionId")) -1 else item.optInt("simSubscriptionId", -1)
        try {
            SimLines.send(this, id, item.getString("to"), item.getString("body"), subscriptionId)
        } catch (error: Exception) {
            // Not handed to the radio (no permission, no such SIM): the server tries the next number.
            Log.w(TAG, "could not send $id", error)
            val body = org.json.JSONObject().put("status", "failed").put("error", (error.message ?: error.javaClass.simpleName).take(200))
            GatewayStore.enqueue(this, "result:$id:failed", GatewayApi.result(id), body)
        }
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(CHANNEL, getString(R.string.gateway_channel), NotificationManager.IMPORTANCE_LOW)
        channel.setShowBadge(false)
        manager.createNotificationChannel(channel)
    }

    private fun notification(): Notification {
        val open = PendingIntent.getActivity(
            this, 0,
            packageManager.getLaunchIntentForPackage(packageName) ?: Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(getString(R.string.gateway_title))
            .setContentText(getString(R.string.gateway_text))
            .setContentIntent(open)
            .setOngoing(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }
}
