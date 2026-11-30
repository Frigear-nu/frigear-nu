package nu.frigear.sysgear

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import java.time.Instant
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * What the gateway keeps between runs: the server and the device token (the token AES-GCM encrypted with a key that
 * never leaves the Android Keystore), what it last did (for the Status screen), and the requests it could not deliver
 * yet (received texts and send results, retried on the next round).
 */
object GatewayStore {
    private const val PREFS = "sysgear_gateway"
    private const val KEY_ALIAS = "sysgear_device_token"
    private const val MAX_PENDING = 500

    data class Config(val server: String, val token: String, val intervalSeconds: Int)

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun now(): String = Instant.now().toString()

    // --- Config -------------------------------------------------------------------------------------------------

    @Synchronized
    fun saveConfig(context: Context, server: String, token: String, intervalSeconds: Int) {
        prefs(context).edit()
            .putString("server", server.trimEnd('/'))
            .putString("token", encrypt(token))
            .putInt("interval", intervalSeconds.coerceIn(5, 600))
            .apply()
    }

    @Synchronized
    fun config(context: Context): Config? {
        val prefs = prefs(context)
        val server = prefs.getString("server", null) ?: return null
        val sealed = prefs.getString("token", null) ?: return null
        val token = try {
            decrypt(sealed)
        } catch (_: Exception) {
            return null
        }
        return Config(server, token, prefs.getInt("interval", 20))
    }

    /** Forgets everything: config, status and undelivered requests (unpaired). */
    @Synchronized
    fun clear(context: Context) {
        prefs(context).edit().clear().apply()
    }

    // --- Status ---------------------------------------------------------------------------------------------------

    @Synchronized
    fun update(context: Context, block: SharedPreferences.Editor.() -> Unit) {
        prefs(context).edit().apply(block).apply()
    }

    @Synchronized
    fun recordLine(context: Context, subscriptionId: Int, field: String, party: String) {
        if (subscriptionId < 0) return
        val prefs = prefs(context)
        val lines = JSONObject(prefs.getString("lines", "{}") ?: "{}")
        val line = lines.optJSONObject(subscriptionId.toString()) ?: JSONObject()
        line.put("${field}At", now())
        line.put(if (field == "lastSent") "lastSentTo" else "lastReceivedFrom", party)
        lines.put(subscriptionId.toString(), line)
        prefs.edit().putString("lines", lines.toString()).apply()
    }

    @Synchronized
    fun status(context: Context, running: Boolean): JSONObject {
        val prefs = prefs(context)
        val lines = JSONObject(prefs.getString("lines", "{}") ?: "{}")
        val list = JSONArray()
        for (key in lines.keys()) {
            val line = lines.getJSONObject(key)
            list.put(JSONObject()
                .put("subscriptionId", key.toInt())
                .put("lastSentAt", line.opt("lastSentAt") ?: JSONObject.NULL)
                .put("lastSentTo", line.opt("lastSentTo") ?: JSONObject.NULL)
                .put("lastReceivedAt", line.opt("lastReceivedAt") ?: JSONObject.NULL)
                .put("lastReceivedFrom", line.opt("lastReceivedFrom") ?: JSONObject.NULL))
        }
        return JSONObject()
            .put("running", running)
            .put("online", prefs.getBoolean("online", false))
            .put("lastClaimAt", prefs.getString("lastClaimAt", null) ?: JSONObject.NULL)
            .put("lastHeartbeatAt", prefs.getString("lastHeartbeatAt", null) ?: JSONObject.NULL)
            .put("lastError", prefs.getString("lastError", null) ?: JSONObject.NULL)
            .put("queued", prefs.getInt("queued", 0))
            .put("pendingInbound", pending(context).count { it.optString("path").endsWith("/inbound") })
            .put("lines", list)
    }

    // --- Undelivered requests -------------------------------------------------------------------------------------

    /** A request to retry: `{ key, path, body }`. A newer one with the same key replaces the older. */
    @Synchronized
    fun enqueue(context: Context, key: String, path: String, body: JSONObject) {
        val prefs = prefs(context)
        val list = JSONArray(prefs.getString("pending", "[]") ?: "[]")
        val kept = JSONArray()
        for (i in 0 until list.length()) {
            val item = list.getJSONObject(i)
            if (item.optString("key") != key) kept.put(item)
        }
        kept.put(JSONObject().put("key", key).put("path", path).put("body", body))
        // Oldest first out when it overflows: a phone offline for days should not grow without bound.
        val trimmed = JSONArray()
        for (i in maxOf(0, kept.length() - MAX_PENDING) until kept.length()) trimmed.put(kept.get(i))
        prefs.edit().putString("pending", trimmed.toString()).apply()
    }

    @Synchronized
    fun pending(context: Context): List<JSONObject> {
        val list = JSONArray(prefs(context).getString("pending", "[]") ?: "[]")
        return (0 until list.length()).map { list.getJSONObject(it) }
    }

    @Synchronized
    fun remove(context: Context, key: String) {
        val prefs = prefs(context)
        val list = JSONArray(prefs.getString("pending", "[]") ?: "[]")
        val kept = JSONArray()
        for (i in 0 until list.length()) {
            val item = list.getJSONObject(i)
            if (item.optString("key") != key) kept.put(item)
        }
        prefs.edit().putString("pending", kept.toString()).apply()
    }

    // --- Keystore -------------------------------------------------------------------------------------------------

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private fun encrypt(value: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val sealed = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(sealed, Base64.NO_WRAP)
    }

    private fun decrypt(value: String): String {
        val sealed = Base64.decode(value, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed.copyOfRange(0, 12)))
        return String(cipher.doFinal(sealed.copyOfRange(12, sealed.size)), Charsets.UTF_8)
    }
}
