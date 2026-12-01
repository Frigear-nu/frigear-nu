package nu.frigear.sysgear

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** The routes of a paired phone in `@frigear-nu/sms` (`/api/sms/device/...`), with its device token. Blocking: call off the main thread. */
class GatewayApi(private val server: String, private val token: String) {
    class HttpError(val status: Int, message: String) : Exception(message)

    companion object {
        const val HEARTBEAT = "/api/sms/device/heartbeat"
        const val CLAIM = "/api/sms/device/outbox/claim"
        const val INBOUND = "/api/sms/device/inbound"

        fun result(id: String) = "/api/sms/device/outbox/${URLEncoder.encode(id, "UTF-8").replace("+", "%20")}/result"
    }

    /** POSTs JSON and answers the response body; throws [HttpError] for a 4xx/5xx answer. */
    fun post(path: String, body: JSONObject): String {
        val connection = URL(server.trimEnd('/') + path).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = "POST"
            connection.connectTimeout = 15_000
            connection.readTimeout = 20_000
            connection.doOutput = true
            connection.setRequestProperty("Authorization", "Bearer $token")
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setRequestProperty("Accept", "application/json")
            connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            if (status >= 400) throw HttpError(status, "HTTP $status ${text.take(200)}")
            return text
        } finally {
            connection.disconnect()
        }
    }

    fun heartbeat(lines: JSONArray): JSONObject =
        JSONObject(post(HEARTBEAT, JSONObject().put("platform", "android").put("lines", lines)).ifBlank { "{}" })

    fun claim(limit: Int): JSONArray =
        JSONArray(post(CLAIM, JSONObject().put("limit", limit)).ifBlank { "[]" })
}
