// Typed path builders of the SMS HTTP API. App code, tests, docs and the phone app use these instead of string
// literals. Every id is URL-encoded.

const enc = encodeURIComponent

const ADMIN = '/api/admin/sms'
const BASE = '/api/sms'

export const smsApi = {
  admin: {
    /** `GET` the provider types (`system-admin:read`). */
    providerTypes: `${ADMIN}/provider-types`,
    /** `GET` config and database providers, `POST` to add one (`system-admin:write`). */
    providers: `${ADMIN}/providers`,
    /** `PATCH` / `DELETE` a database provider. */
    provider: (id: string) => `${ADMIN}/providers/${enc(id)}`,
    /** `POST { to, body, from? }` sends a test message through the provider. */
    providerTest: (id: string) => `${ADMIN}/providers/${enc(id)}/test`,
    /** `GET` the numbers a message can go out from now (`sms:send-numbers`), for a "From" picker. */
    sendNumbers: `${ADMIN}/send-numbers`,
    /** `GET` numbers, `POST` to add one. */
    numbers: `${ADMIN}/numbers`,
    number: (id: string) => `${ADMIN}/numbers/${enc(id)}`,
    /** `GET` phones, `POST` to add one (then pair it). */
    devices: `${ADMIN}/devices`,
    device: (id: string) => `${ADMIN}/devices/${enc(id)}`,
    /** `POST { purpose }` makes a pairing or unlock code (shown once, valid 10 minutes). */
    devicePairing: (id: string) => `${ADMIN}/devices/${enc(id)}/pairing`,
    /** `POST` revokes the phone's token (it must be paired again). */
    deviceRevoke: (id: string) => `${ADMIN}/devices/${enc(id)}/revoke`,
    /** `GET ?direction=out|in` the message log, paginated. */
    messages: `${ADMIN}/messages`,
    /** `GET` recent broadcasts, `POST` to send one (`sms:broadcast`). */
    broadcasts: `${ADMIN}/broadcasts`,
    /** `POST { audience }` counts the recipients. */
    broadcastPreview: `${ADMIN}/broadcasts/preview`,
  },
  /** `POST { code }` (or as a signed-in admin with `sms:pair`) pairs a phone and answers its token. */
  pair: `${BASE}/pair`,
  /** `POST { deviceId }` as a signed-in admin with `sms:pair`: an unlock code for the phone's settings. */
  unlock: `${BASE}/unlock`,
  /** The routes of a paired phone (`Authorization: Bearer smd_…`). */
  device: {
    heartbeat: `${BASE}/device/heartbeat`,
    /** `POST` claims the messages waiting for this phone. */
    claim: `${BASE}/device/outbox/claim`,
    /** `POST { status, error? }` reports what became of a claimed message. */
    result: (id: string) => `${BASE}/device/outbox/${enc(id)}/result`,
    /** `POST { from, to, body, externalId, receivedAt? }` a text the phone received. */
    inbound: `${BASE}/device/inbound`,
    /** `POST { to, body, from? }` a text composed on the phone. */
    send: `${BASE}/device/send`,
    /** `PATCH { channels, unlockCode }` changes what the phone offers. */
    channels: `${BASE}/device/channels`,
    /** `POST` registers the phone for push notifications (same body as push's device registration). */
    push: `${BASE}/device/push`,
  },
  webhooks: {
    inbound: (providerId: string) => `${BASE}/webhooks/${enc(providerId)}/inbound`,
    status: (providerId: string) => `${BASE}/webhooks/${enc(providerId)}/status`,
  },
} as const
