import { z } from 'zod'
import { grantListShape } from '@frigear-nu/auth/grants'

// Request bodies of the SMS routes (zod, for h3's `readValidatedBody`).

const name = z.string().trim().min(1).max(120)
const operationId = z.string().trim().min(1).max(120).nullable()
const settings = z.record(z.string().max(80), z.string().max(4000))

export const providerCreateSchema = z.object({
  type: z.string().trim().min(1).max(80),
  name,
  config: settings.optional(),
  secrets: settings.optional(),
  priority: z.number().int().min(0).max(10_000).optional(),
  enabled: z.boolean().optional(),
})

export const providerPatchSchema = providerCreateSchema.omit({ type: true }).partial()

export const testSendSchema = z.object({
  to: z.string().trim().min(1).max(40),
  body: z.string().trim().min(1).max(1600).optional(),
  from: z.string().trim().max(80).optional(),
})

export const numberCreateSchema = z.object({
  providerId: z.string().trim().min(1).max(120),
  number: z.string().trim().min(1).max(40),
  label: z.string().trim().max(120).nullable().optional(),
  canSend: z.boolean().optional(),
  canReceive: z.boolean().optional(),
  operationId: operationId.optional(),
  isDefault: z.boolean().optional(),
  priority: z.number().int().min(0).max(10_000).optional(),
  enabled: z.boolean().optional(),
  rateLimit: z.number().int().min(1).max(100_000).nullable().optional(),
})

export const numberPatchSchema = numberCreateSchema.partial().extend({
  number: z.string().trim().max(40).nullable().optional(),
})

const channels = z.object({ notifySms: z.boolean(), inboxSms: z.boolean(), push: z.boolean() }).partial()

export const deviceCreateSchema = z.object({
  name,
  operationId: operationId.optional(),
  channels: channels.optional(),
  /** iPhones: the wake-up email address. */
  wakeEmail: z.email().trim().max(254).nullable().optional(),
  /** iPhones: the phone's own number (its one line). */
  number: z.string().trim().max(40).nullable().optional(),
})

export const devicePatchSchema = deviceCreateSchema.partial()

export const pairingSchema = z.object({ purpose: z.enum(['pair', 'unlock']).default('pair') })

const platform = z.enum(['android', 'ios'])

const line = z.object({
  subscriptionId: z.number().int(),
  number: z.string().trim().max(40).nullable().optional(),
  carrier: z.string().trim().max(80).nullable().optional(),
  slot: z.number().int().min(0).max(16).nullable().optional(),
})

export const pairSchema = z.object({
  code: z.string().trim().min(16).max(200).optional(),
  name: name.optional(),
  platform,
  operationId: operationId.optional(),
  lines: z.array(line).max(8).optional(),
})

export const unlockSchema = z.object({ deviceId: z.string().trim().min(1).max(120) })

export const heartbeatSchema = z.object({
  platform: platform.optional(),
  lines: z.array(line).max(8).optional(),
})

export const claimSchema = z.object({ limit: z.number().int().min(1).max(50).optional() }).default({})

export const resultSchema = z.object({
  status: z.enum(['sent', 'delivered', 'failed']),
  error: z.string().trim().max(500).optional(),
})

export const deviceInboundSchema = z.object({
  from: z.string().trim().min(1).max(40),
  /** The number it came in on; or `subscriptionId` for a SIM that does not know its number. */
  to: z.string().trim().max(40).optional(),
  subscriptionId: z.number().int().optional(),
  body: z.string().max(5000),
  /** The phone's own id of the message, so a retry is stored once. */
  externalId: z.string().trim().min(1).max(200),
  receivedAt: z.iso.datetime({ offset: true }).optional(),
})

export const deviceSendSchema = z.object({
  to: z.string().trim().min(1).max(40),
  body: z.string().trim().min(1).max(1600),
  /** A line of this phone (number or number id); its first enabled line without it. */
  from: z.string().trim().max(80).optional(),
})

export const channelsSchema = z.object({
  channels,
  unlockCode: z.string().trim().min(16).max(200),
})

export const devicePushSchema = z.object({
  platform,
  token: z.string().trim().min(1).max(4096),
  provider: z.enum(['fcm', 'apns']).optional(),
  replaces: z.string().trim().max(4096).optional(),
  secret: z.string().trim().min(16).max(200).optional(),
  appId: z.string().trim().max(200).optional(),
  locale: z.string().trim().max(35).optional(),
})

const audience = z.object({
  grants: grantListShape.optional(),
  numbers: z.array(z.string().trim().min(1).max(40)).max(1000).optional(),
})

export const broadcastPreviewSchema = z.object({ audience })

export const broadcastSchema = z.object({
  audience,
  body: z.string().trim().min(1).max(1600),
  from: z.string().trim().max(80).nullable().optional(),
})

export const messagesQuerySchema = {
  direction: z.enum(['out', 'in']).default('out'),
  status: z.enum(['queued', 'claimed', 'sent', 'delivered', 'failed']).optional(),
  broadcastId: z.string().trim().max(120).optional(),
  /** The module that sent it (`sms`, `sms-broadcast`, `inbox`, `shifts`, ...). */
  source: z.string().trim().max(80).optional(),
}
