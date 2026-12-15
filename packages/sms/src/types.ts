import type { H3Event } from 'h3'
import type { Translated } from '@frigear-nu/notify/types'

export type { Translated }

// --- Providers -----------------------------------------------------------------------------------------------------

/** One setting of a provider type, as the admin form shows it. A `secret` one is stored encrypted and never shown. */
export type SmsProviderField = {
  key: string
  label: Translated
  description?: Translated
  placeholder?: string
  secret?: boolean
  required?: boolean
}

/** A provider type registered with `extendSms` (built in: `device`, `twilio`). */
export type SmsProviderRegistration = {
  /** Lower case words joined by `.`, `_` or `-` (`twilio`, `acme.sms`). */
  type: string
  label: Translated
  icon?: string
  /** Absolute path of a server file default-exporting `defineSmsProvider({ ... })`. */
  adapter: string
  /** The settings an admin fills in for a provider of this type (and the keys a config provider sets). */
  configSchema?: SmsProviderField[]
}

export type SmsExtension = { providers?: SmsProviderRegistration[] }

/** What the app sees of a provider type (`GET /api/admin/sms/provider-types`). */
export type SmsProviderTypeDto = {
  type: string
  label: Translated
  icon?: string
  configSchema: SmsProviderField[]
  /** Whether an admin can add providers of this type (not `device`: phones are paired, not configured). */
  creatable: boolean
}

/** A provider as its adapter gets it: settings and decrypted secrets together, by field key. */
export type SmsProviderRuntime = {
  id: string
  type: string
  name: string
  /** Settings that are not secret. */
  config: Record<string, string>
  /** Secret settings, decrypted (database providers) or from runtime config (config providers). */
  secrets: Record<string, string>
  priority: number
  enabled: boolean
  /** `config`: from `nuxt.config` / env, read-only. `db`: added in the admin. */
  source: 'config' | 'db'
}

/** A number as routing and adapters see it. */
export type SmsNumberRuntime = {
  id: string
  providerId: string
  deviceId: string | null
  /** E.164 or an outbound alphanumeric sender ID; `null` for a phone line whose number is not known yet. */
  number: string | null
  label: string | null
  /** The SIM line on a paired phone (Android subscription id). */
  simSubscriptionId: number | null
  canSend: boolean
  canReceive: boolean
  operationId: string | null
  isDefault: boolean
  /** Lower goes first. */
  priority: number
  enabled: boolean
  /** Messages per 30 minutes for bulk sends from this number (phones), `null` for no limit. */
  rateLimit: number | null
  source: 'config' | 'db'
}

export type SmsSendContext = {
  event?: H3Event
  provider: SmsProviderRuntime
  number: SmsNumberRuntime
  message: { id: string, to: string, body: string }
  /** Where the provider can report delivery (`POST /api/sms/webhooks/:providerId/status`), absolute when known. */
  statusUrl?: string
}

/** Provider-reported decimal in major units, preserving its sign and sub-cent precision. */
export type SmsCost = { price: string, currency: string }

/** The provider's message ID and optional price, or a queued result for a phone. */
export type SmsSendResult = { externalId?: string | null, cost?: SmsCost } | { queued: true }

/** An inbound message a provider's webhook carried. */
export type SmsInbound = {
  cost?: SmsCost
  externalId: string
  from: string
  to: string
  body: string
  receivedAt?: Date | string
}

export type SmsStatusUpdate = {
  cost?: SmsCost
  externalId: string
  status: 'sent' | 'delivered' | 'failed'
  error?: string
}

export type SmsWebhookContext = {
  provider: SmsProviderRuntime
  /** The request body as text, for the signature check. */
  rawBody: string
  /** The URL the provider called, as it signed it (`x-forwarded-*` honoured). */
  url: string
}

/** A provider adapter, the default export of the file an `extendSms` registration names (`defineSmsProvider`). */
export type SmsProviderAdapter = {
  /** Sends one message. Throw to fail it: routing then tries the next number. */
  send: (ctx: SmsSendContext) => SmsSendResult | Promise<SmsSendResult>
  /** Reads `POST /api/sms/webhooks/:providerId/inbound`. Verify the request first (throw a 401). */
  inbound?: (event: H3Event, ctx: SmsWebhookContext) => SmsInbound[] | Promise<SmsInbound[]>
  /** What the inbound webhook answers the provider (Twilio wants TwiML); JSON `{ received }` without it. */
  inboundResponse?: { contentType: string, body: string }
  /** Reads `POST /api/sms/webhooks/:providerId/status`. Verify the request first (throw a 401). */
  status?: (event: H3Event, ctx: SmsWebhookContext) => SmsStatusUpdate[] | Promise<SmsStatusUpdate[]>
  /** Checks the settings (the admin's "Test" action): answer a problem as text, or nothing when it is fine. */
  verify?: (provider: SmsProviderRuntime) => string | undefined | Promise<string | undefined>
}

// --- Sending ---------------------------------------------------------------------------------------------------------

export type SmsOutboxStatus = 'queued' | 'claimed' | 'sent' | 'delivered' | 'failed'

/**
 * The module that sent a message: what other modules pass as `meta.source` to notify (`notifyUser` sets the topic's
 * module, `shifts` for `shifts.reminder`), `inbox` for replies, `sms` for the admin's test and texts composed on a
 * phone, `sms-broadcast` for the admin's group sends. `notify` when a dispatch named none.
 */
export type SmsSource = 'sms' | 'sms-broadcast' | 'inbox' | 'notify' | (string & {})

export type SendSmsInput = {
  /** E.164 (`+4512345678`); `00` is read as `+`. */
  to: string
  body: string
  /** The international number, alphanumeric sender ID or number record ID to send from. Without it, routing picks one. */
  from?: string | null
  /** Prefer the operation's default send number. */
  operationId?: string | null
  source?: SmsSource
  /** The notify topic it was sent for (`shifts.reminder`), when there is one. */
  topic?: string | null
  /** Your own reference (a thread id, a campaign id), passed back in the hooks. */
  ref?: string | null
  /** `false` with `from`: never try another number. Defaults to `true`. */
  failover?: boolean
  /** With the database: store the message and let the `sms:deliver` task send it. */
  defer?: boolean
  /** The broadcast a message belongs to (light mass send). */
  broadcastId?: string | null
  event?: H3Event
}

export type SendSmsResult = {
  /** The outbox id (`smo_…`); without the database an id that is not stored. */
  id: string
  status: SmsOutboxStatus
  numberId: string | null
  providerId: string | null
  externalId: string | null
  error: string | null
}

// --- Hooks -----------------------------------------------------------------------------------------------------------

export type SmsReceivedContext = {
  id: string
  to: string
  from: string
  body: string
  receivedAt: Date
  providerId: string
  numberId: string | null
  deviceId?: string | null
  operationId?: string | null
  event?: H3Event
}

export type SmsMessageContext = {
  id: string
  to: string
  from: string | null
  source: string | null
  topic: string | null
  ref: string | null
  providerId: string | null
  error?: string | null
}

export type SmsDeviceStatusContext = {
  deviceId: string
  status: 'online' | 'offline'
}

// --- Devices ---------------------------------------------------------------------------------------------------------

export type SmsDeviceChannels = {
  /** Sends notify's SMS (and other `sendSms` calls routed to its lines). */
  notifySms: boolean
  /** Two-way SMS for the inbox: texts it receives become inbox threads. */
  inboxSms: boolean
  /** Push notifications to the phone itself. */
  push: boolean
}

export type SmsDevicePlatform = 'android' | 'ios'

/** A SIM line a phone reports (Android `SubscriptionManager`). */
export type SmsDeviceLine = {
  subscriptionId: number
  /** E.164, when the SIM knows its number. */
  number?: string | null
  carrier?: string | null
  slot?: number | null
}

// --- DTOs ------------------------------------------------------------------------------------------------------------

export type SmsProviderDto = {
  id: string
  type: string
  name: string
  config: Record<string, string>
  /** Which secret fields have a value (never the value). */
  secretsSet: string[]
  priority: number
  enabled: boolean
  source: 'config' | 'db'
  /** Whether its required settings are filled in. */
  configured: boolean
  createdAt: string | null
  updatedAt: string | null
}

export type SmsProviderInput = {
  type: string
  name: string
  config?: Record<string, string>
  /** New secret values; a key left out (or empty) keeps the stored one. */
  secrets?: Record<string, string>
  priority?: number
  enabled?: boolean
}

export type SmsNumberDto = {
  id: string
  providerId: string
  deviceId: string | null
  number: string | null
  label: string | null
  simSubscriptionId: number | null
  canSend: boolean
  canReceive: boolean
  operationId: string | null
  isDefault: boolean
  priority: number
  enabled: boolean
  rateLimit: number | null
  source: 'config' | 'db'
  createdAt: string | null
}

/** A number a message can go out from now (`GET /api/admin/sms/send-numbers`): the choices of a "From" picker. */
export type SmsSendNumberDto = {
  /** What `from` takes (`sendSms`, notify's `meta.from`). */
  id: string
  /** E.164 or an alphanumeric sender ID. */
  number: string
  label: string | null
  operationId: string | null
  isDefault: boolean
}

export type SmsNumberInput = {
  providerId: string
  number: string
  label?: string | null
  canSend?: boolean
  canReceive?: boolean
  operationId?: string | null
  isDefault?: boolean
  priority?: number
  enabled?: boolean
  rateLimit?: number | null
}

export type SmsDeviceDto = {
  id: string
  name: string
  platform: SmsDevicePlatform | null
  operationId: string | null
  channels: SmsDeviceChannels
  paired: boolean
  online: boolean
  lastSeenAt: string | null
  pairedById: number | null
  pushDeviceId: string | null
  /** iPhones: where the wake-up email goes when messages wait (its Shortcuts automation sends them). */
  wakeEmail: string | null
  createdAt: string
  revokedAt: string | null
}

export type SmsDeviceInput = {
  name: string
  operationId?: string | null
  /** iPhones: the wake-up email address (`null` clears it). */
  wakeEmail?: string | null
  /**
   * iPhones: the phone's own number. iOS cannot report its SIM lines, so this is its one line (it sends from the
   * default line only). `null` leaves the line without a number.
   */
  number?: string | null
  channels?: Partial<SmsDeviceChannels>
}

export type SmsPairingPurpose = 'pair' | 'unlock'

/** A pairing or unlock code, shown once (`POST /api/admin/sms/devices/:id/pairing`). */
export type SmsPairingDto = {
  code: string
  purpose: SmsPairingPurpose
  expiresAt: string
  /** What the QR code holds: `{ server, code, purpose }` as JSON. */
  qr: string
}

/** `POST /api/sms/pair`: the device's token, shown once. */
export type SmsPairResultDto = {
  /** `smd_…`: send it as `Authorization: Bearer <token>` on the device routes. */
  token: string
  device: SmsDeviceDto
  numbers: SmsNumberDto[]
}

/** What a phone gets back from a heartbeat. */
export type SmsDeviceStateDto = {
  device: SmsDeviceDto
  numbers: SmsNumberDto[]
  /** Messages waiting for this phone. */
  queued: number
}

/** A message a phone claimed to send. */
export type SmsDeviceOutboxItemDto = {
  id: string
  to: string
  body: string
  from: string
  numberId: string
  simSubscriptionId: number | null
}

export type SmsOutboxDto = {
  price: string | null
  currency: string | null
  id: string
  direction: 'out'
  to: string
  from: string | null
  numberId: string | null
  body: string
  /** The module that sent it (`SmsSource`). */
  source: string | null
  /** The notify topic it was sent for. */
  topic: string | null
  ref: string | null
  status: SmsOutboxStatus
  providerId: string | null
  externalId: string | null
  attempts: number
  triedNumberIds: string[]
  broadcastId: string | null
  error: string | null
  createdAt: string
  updatedAt: string
}

export type SmsInboundDto = {
  price: string | null
  currency: string | null
  id: string
  direction: 'in'
  to: string
  from: string
  numberId: string | null
  body: string
  providerId: string
  externalId: string
  receivedAt: string
}

export type SmsMessageDto = SmsOutboxDto | SmsInboundDto

/** `GET /api/admin/sms/messages`: one page of the log, and the modules that sent something (the filter's choices). */
export type SmsMessagesPageDto = {
  items: SmsMessageDto[]
  total: number
  page: number
  pageSize: number
  sources: string[]
}

export type SmsBroadcastAudience = {
  /** Grants (`role`, `team`, `operation`, ...) whose members get it; never `public` or `signed-in`. */
  grants?: Array<{ kind: string } & Record<string, unknown>>
  /** Numbers typed in (E.164). */
  numbers?: string[]
}

export type SmsBroadcastInput = {
  audience: SmsBroadcastAudience
  body: string
  /** A number, sender name or number record ID; empty for automatic. */
  from?: string | null
}

export type SmsBroadcastPreviewDto = {
  /** Numbers it will go to. */
  recipients: number
  /** People of the grants without a phone number. */
  noPhone: number
  /** People who turned off SMS for `sms.broadcast`. */
  optedOut: number
}

export type SmsBroadcastDto = {
  id: string
  body: string
  from: string | null
  audience: SmsBroadcastAudience
  total: number
  sent: number
  failed: number
  queued: number
  createdById: number | null
  createdAt: string
}

// --- Push (`#sms/push`) ------------------------------------------------------------------------------------------------

/** The parts of `@frigear-nu/push` SMS uses, when it is installed (owner type `sms-device`). */
export type SmsPushBridge = {
  sendPushToOwners: (event: H3Event | undefined, message: { owners: Array<{ type: string, id: string }>, title: Translated, body: Translated, url?: string, data?: Record<string, string> }) => Promise<unknown>
  registerPushDeviceForOwner: (event: H3Event, owner: { type: string, id: string }, input: { platform: 'ios' | 'android', token: string, provider?: 'fcm' | 'apns', replaces?: string, secret?: string, appId?: string, locale?: string }) => Promise<{ id: string } & Record<string, unknown>>
  removePushDevicesOfOwner: (owner: { type: string, id: string }, id?: string) => Promise<void>
}

// --- Options ---------------------------------------------------------------------------------------------------------

/** A provider set in `nuxt.config` (`sms.providers.<id>`) or env (`NUXT_SMS_PROVIDERS_<ID>_<KEY>`). */
export type SmsConfigProvider = {
  type: string
  name?: string
  priority?: number | string
  enabled?: boolean | string
  /** Its E.164 numbers and alphanumeric sender IDs, as a list or comma separated (env). */
  numbers?: string[] | string
} & Record<string, unknown>

export type ModuleOptions = {
  /**
   * Store providers, numbers, phones and messages in the database. `'auto'` (the default): on when the app has
   * `hub.db`. `true` requires it; `false` keeps SMS to the providers of `nuxt.config` (no phones, no log, no inbox).
   */
  database?: 'auto' | boolean
  /** Providers from config, by id. Env can fill in their settings (`NUXT_SMS_PROVIDERS_TWILIO_AUTH_TOKEN`). */
  providers?: Record<string, SmsConfigProvider>
  /** Provider types of the host (`extendSms` for modules). */
  extraProviders?: SmsProviderRegistration[]
  /** Seconds a phone has to claim a queued message before routing tries the next number. Defaults to 60. */
  claimTimeoutSeconds?: number
  /**
   * The same for iPhones, which are woken by email (delivery and the Shortcuts automation take longer). Defaults to
   * 600 (10 minutes).
   */
  iosClaimTimeoutSeconds?: number
  /** Minutes without a heartbeat before a phone counts as offline. Defaults to 5. */
  offlineAfterMinutes?: number
  /** Days messages are kept in the log. Defaults to 90; `false` keeps them. */
  retentionDays?: number | false
  /** Messages the `sms:deliver` task sends per run. Defaults to 100. */
  batchSize?: number
  /** Cron of `sms:sweep` and `sms:deliver`; `false` registers them without a schedule. Defaults to every minute. */
  cron?: string | false
  pages?: {
    /** The admin pages, under the admin area (`/admin/sms`). `false` leaves them out. */
    admin?: string | boolean
  }
}

export type SmsRuntimeConfig = {
  /** `NUXT_SMS_SECRET_KEY`: encrypts the secrets of database providers. Falls back to one derived from `NUXT_APP_SECRET`. */
  secretKey: string
  database: boolean
  providers: Record<string, SmsConfigProvider>
  claimTimeoutSeconds: number
  iosClaimTimeoutSeconds: number
  offlineAfterMinutes: number
  retentionDays: number | false
  batchSize: number
}

export type SmsPublicConfig = {
  database: boolean
  pages: { admin?: string, numbers?: string, phones?: string, messages?: string }
}
