import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { SmsBroadcastAudience, SmsDeviceChannels } from '../../../types'

// Registered only with `sms.database` on. Providers of `nuxt.config` are no rows: they are merged in at run time.
// There is deliberately no foreign key to `users` (that table is registered from another file), nor from a number to a
// provider: a number may belong to a provider of the config, which has no row.

/** Providers added in the admin. Secrets are AES-GCM encrypted (`NUXT_SMS_SECRET_KEY`, else from `NUXT_APP_SECRET`). */
export const smsProviders = sqliteTable('sms_providers', {
  /** `smp_` + random id. */
  id: text().primaryKey(),
  /** The registered provider type (`twilio`, a host's own). */
  type: text().notNull(),
  name: text().notNull(),
  /** Settings that are not secret, by field key. */
  config: text({ mode: 'json' }).$type<Record<string, string>>().notNull(),
  /** The secret settings as one sealed JSON object (`v1.<iv>.<ciphertext>`); `null` without any. */
  secretsEnc: text(),
  /** Lower goes first. */
  priority: integer().notNull().default(100),
  enabled: integer({ mode: 'boolean' }).notNull().default(true),
  /** Always `db`: config providers have no row. */
  source: text().notNull().default('db'),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
})

/** Paired phones (the `device` provider). The token is only stored as its SHA-256 hash. */
export const smsDevices = sqliteTable('sms_devices', {
  /** `smd_` + random id. */
  id: text().primaryKey(),
  name: text().notNull(),
  /** `android | ios`, as the phone said when it paired; `null` before. */
  platform: text(),
  operationId: text(),
  /** What the phone offers: notify SMS out, inbox SMS two-way, push to the phone. */
  channels: text({ mode: 'json' }).$type<SmsDeviceChannels>().notNull(),
  /** SHA-256 (hex) of the phone's `smd_…` token; `null` until paired and after a revoke. */
  secretHash: text().unique(),
  /** The `push_devices` row of the phone (`@frigear-nu/push`, owner `sms-device`). */
  pushDeviceId: text(),
  /**
   * iPhones: the address a wake-up email goes to when messages wait for the phone. Its Shortcuts automation ("When I
   * get an email" from the server's sender) runs the send shortcut, which claims and sends them.
   */
  wakeEmail: text(),
  /** When the last wake-up email went out (one per minute while messages wait). */
  wakeEmailedAt: integer({ mode: 'timestamp' }),
  /** Whether the phone sent a heartbeat lately (`sms:sweep` turns it off). */
  online: integer({ mode: 'boolean' }).notNull().default(false),
  lastSeenAt: integer({ mode: 'timestamp' }),
  pairedById: integer(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  revokedAt: integer({ mode: 'timestamp' }),
})

/** Numbers to send from and receive on: of an API provider, or a SIM line of a paired phone (`deviceId`). */
export const smsNumbers = sqliteTable('sms_numbers', {
  /** `smn_` + random id. */
  id: text().primaryKey(),
  /** A provider row's id, a config provider's key, or `device` for a phone's line. */
  providerId: text().notNull(),
  deviceId: text().references(() => smsDevices.id, { onDelete: 'cascade' }),
  /** E.164; `null` for a phone line whose SIM does not know its number until an admin fills it in. */
  number: text().unique(),
  label: text(),
  /** The Android subscription id of a phone's SIM line. */
  simSubscriptionId: integer(),
  canSend: integer({ mode: 'boolean' }).notNull().default(true),
  canReceive: integer({ mode: 'boolean' }).notNull().default(true),
  operationId: text(),
  /** The operation's (or, without one, the app's) default send number. */
  isDefault: integer({ mode: 'boolean' }).notNull().default(false),
  /** Lower goes first. */
  priority: integer().notNull().default(100),
  enabled: integer({ mode: 'boolean' }).notNull().default(true),
  /** Bulk messages per 30 minutes (phones); `null`: no limit. */
  rateLimit: integer(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
}, t => [
  uniqueIndex('sms_numbers_device_line_idx').on(t.deviceId, t.simSubscriptionId),
  index('sms_numbers_operation_idx').on(t.operationId),
])

/** One-time codes: `pair` hands a phone its token, `unlock` lets it change its channels. Valid 10 minutes, used once. */
export const smsPairings = sqliteTable('sms_pairings', {
  /** `smq_` + random id. */
  id: text().primaryKey(),
  /** SHA-256 (hex) of the code. */
  codeHash: text().notNull().unique(),
  deviceId: text().notNull().references(() => smsDevices.id, { onDelete: 'cascade' }),
  /** `pair | unlock`. */
  purpose: text().notNull(),
  expiresAt: integer({ mode: 'timestamp' }).notNull(),
  usedAt: integer({ mode: 'timestamp' }),
  createdById: integer(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
})

/** Light mass sends from the admin; their messages are outbox rows with `broadcastId`. */
export const smsBroadcasts = sqliteTable('sms_broadcasts', {
  /** `smb_` + random id. */
  id: text().primaryKey(),
  body: text().notNull(),
  /** The number (E.164) or number id asked for; `null`: automatic. */
  fromRequested: text(),
  audience: text({ mode: 'json' }).$type<SmsBroadcastAudience>().notNull(),
  total: integer().notNull().default(0),
  createdById: integer(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
})

/** Every message sent, through any provider: the queue of the phones and the log. */
export const smsOutbox = sqliteTable('sms_outbox', {
  /** `smo_` + random id. */
  id: text().primaryKey(),
  /** The number it goes (or went) out from; `null` while no number was picked (deferred). */
  numberId: text(),
  /** That number, E.164, kept for the log. */
  fromNumber: text(),
  to: text().notNull(),
  body: text().notNull(),
  /** The module that sent it (`sms`, `sms-broadcast`, `inbox`, `shifts`, ...). */
  source: text(),
  /** The notify topic it was sent for (`shifts.reminder`). */
  topic: text(),
  ref: text(),
  /** `queued | claimed | sent | delivered | failed`. */
  status: text().notNull(),
  providerId: text(),
  externalId: text(),
  price: text(),
  currency: text(),
  attempts: integer().notNull().default(0),
  /** The numbers tried so far, in order (failover). */
  triedNumberIds: text({ mode: 'json' }).$type<string[]>().notNull(),
  /** What the sender asked for, so failover can pick the next number later. */
  fromRequested: text(),
  operationId: text(),
  failover: integer({ mode: 'boolean' }).notNull().default(true),
  broadcastId: text().references(() => smsBroadcasts.id, { onDelete: 'set null' }),
  error: text(),
  /** When it was handed to its current number (a phone must claim it within `claimTimeoutSeconds`). */
  queuedAt: integer({ mode: 'timestamp' }),
  claimedAt: integer({ mode: 'timestamp' }),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
}, t => [
  index('sms_outbox_status_idx').on(t.status, t.numberId),
  index('sms_outbox_external_idx').on(t.providerId, t.externalId),
  index('sms_outbox_broadcast_idx').on(t.broadcastId),
  index('sms_outbox_created_idx').on(t.createdAt),
  index('sms_outbox_source_idx').on(t.source),
])

/** Every message received, once per provider message id (webhook retries). */
export const smsInbound = sqliteTable('sms_inbound', {
  /** `smi_` + random id. */
  id: text().primaryKey(),
  numberId: text(),
  to: text().notNull(),
  from: text().notNull(),
  body: text().notNull(),
  providerId: text().notNull(),
  externalId: text().notNull(),
  price: text(),
  currency: text(),
  deviceId: text(),
  receivedAt: integer({ mode: 'timestamp' }).notNull(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
}, t => [
  uniqueIndex('sms_inbound_external_idx').on(t.providerId, t.externalId),
  index('sms_inbound_received_idx').on(t.receivedAt),
])
