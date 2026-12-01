import type { H3Event } from 'h3'
import { getRequestURL } from 'h3'
import { and, asc, count, eq, gt, inArray, isNull } from 'drizzle-orm'
import { apiError, badRequest, isoDate, notFound } from '@frigear-nu/module-kit/server'
import { newId, randomToken } from '@frigear-nu/module-kit/id'
import { sha256Hex } from '@frigear-nu/module-kit/crypto'
import { smsPush } from '#sms/push'
import type { SmsDeviceChannels, SmsDeviceDto, SmsDeviceInput, SmsDeviceLine, SmsDeviceOutboxItemDto, SmsDevicePlatform, SmsDeviceStateDto, SmsPairingDto, SmsPairingPurpose, SmsPairResultDto } from '../../../types'
import { SMS_DEVICE_TOKEN_PREFIX, SMS_PUSH_OWNER_TYPE } from '../../utils'
import { normalizeSmsNumber, SMS_DEVICE_DEFAULT_RATE_LIMIT } from '../../utils/phone'
import { useSmsDb } from './sms-db'
import { SMS_DEVICE_PROVIDER_ID } from './sms-providers'
import { smsCheckNumberFree, smsNumberDtos } from './sms-numbers'
import { smsApplyStatus, smsFailover, smsFireMessageHook } from './sms-send'

/** How long a pairing or unlock code is valid. */
export const SMS_PAIRING_TTL_MS = 10 * 60_000

const DEFAULT_CHANNELS: SmsDeviceChannels = { notifySms: true, inboxSms: true, push: true }

type DeviceRow = {
  id: string
  name: string
  platform: string | null
  operationId: string | null
  channels: SmsDeviceChannels
  secretHash: string | null
  pushDeviceId: string | null
  wakeEmail: string | null
  wakeEmailedAt: Date | null
  online: boolean
  lastSeenAt: Date | null
  pairedById: number | null
  createdAt: Date
  revokedAt: Date | null
}

export function toSmsDeviceDto(row: DeviceRow): SmsDeviceDto {
  return {
    id: row.id,
    name: row.name,
    platform: (row.platform as SmsDevicePlatform | null) ?? null,
    operationId: row.operationId,
    channels: { ...DEFAULT_CHANNELS, ...row.channels },
    paired: !!row.secretHash && !row.revokedAt,
    online: row.online && !row.revokedAt,
    lastSeenAt: isoDate(row.lastSeenAt),
    pairedById: row.pairedById,
    pushDeviceId: row.pushDeviceId,
    wakeEmail: row.wakeEmail ?? null,
    createdAt: isoDate(row.createdAt),
    revokedAt: isoDate(row.revokedAt),
  }
}

const channelsOf = (input?: Partial<SmsDeviceChannels>, base: SmsDeviceChannels = DEFAULT_CHANNELS): SmsDeviceChannels => ({
  notifySms: input?.notifySms ?? base.notifySms,
  inboxSms: input?.inboxSms ?? base.inboxSms,
  push: input?.push ?? base.push,
})

export async function smsFindDevice(id: string): Promise<DeviceRow | undefined> {
  const { db, schema } = useSmsDb()
  const [row] = await db.select().from(schema.smsDevices).where(eq(schema.smsDevices.id, id)).limit(1)
  return row as DeviceRow | undefined
}

export async function smsGetDeviceOr404(id: string): Promise<DeviceRow> {
  const row = await smsFindDevice(id)
  if (!row) throw notFound('No such phone.')
  return row
}

export async function smsListDevices(): Promise<SmsDeviceDto[]> {
  const { db, schema } = useSmsDb()
  const rows = await db.select().from(schema.smsDevices).orderBy(asc(schema.smsDevices.name))
  return rows.map(row => toSmsDeviceDto(row as DeviceRow))
}

/** Adds a phone to pair (an admin), or a phone paired by a signed-in admin straight away (`pairedById`). */
export async function smsCreateDevice(input: SmsDeviceInput, createdById: number | null = null): Promise<DeviceRow> {
  const { db, schema } = useSmsDb()
  const now = new Date()
  const [row] = await db.insert(schema.smsDevices).values({
    id: newId('smd'),
    name: input.name,
    platform: null,
    operationId: input.operationId ?? null,
    channels: channelsOf(input.channels),
    secretHash: null,
    pushDeviceId: null,
    wakeEmail: input.wakeEmail?.trim().toLowerCase() || null,
    wakeEmailedAt: null,
    online: false,
    lastSeenAt: null,
    pairedById: createdById,
    createdAt: now,
    updatedAt: now,
    revokedAt: null,
  }).returning()
  return row as DeviceRow
}

export async function smsUpdateDevice(id: string, patch: Partial<SmsDeviceInput>): Promise<SmsDeviceDto> {
  const { db, schema } = useSmsDb()
  const row = await smsGetDeviceOr404(id)
  const changes: Partial<typeof schema.smsDevices.$inferInsert> = { updatedAt: new Date() }
  if (patch.name !== undefined) changes.name = patch.name
  if (patch.operationId !== undefined) changes.operationId = patch.operationId
  if (patch.channels !== undefined) changes.channels = channelsOf(patch.channels, { ...DEFAULT_CHANNELS, ...row.channels })
  if (patch.wakeEmail !== undefined) changes.wakeEmail = patch.wakeEmail?.trim().toLowerCase() || null
  const [updated] = await db.update(schema.smsDevices).set(changes).where(eq(schema.smsDevices.id, id)).returning()
  if (patch.number !== undefined) await smsSetIosLine(id, patch.number)
  return toSmsDeviceDto(updated as DeviceRow)
}

/** The subscription id an iPhone's one line is stored under: iOS reports no SIM lines and sends from its default line. */
export const SMS_IOS_LINE_SUBSCRIPTION_ID = 0

/**
 * Sets an iPhone's number (an admin types it: iOS cannot read it). The phone gets one line, switched on at once: the
 * admin typing the number is the check a reported SIM line waits for. A cleared number keeps the line without one.
 * 409 when another provider or phone has the number already.
 */
async function smsSetIosLine(deviceId: string, number: string | null) {
  const normalized = number ? normalizeSmsNumber(number) : null
  if (number && !normalized) throw badRequest('The number must be in international format, e.g. +4512345678.', { field: 'number' })
  const { db, schema } = useSmsDb()
  const [existing] = await db.select().from(schema.smsNumbers)
    .where(and(eq(schema.smsNumbers.deviceId, deviceId), eq(schema.smsNumbers.simSubscriptionId, SMS_IOS_LINE_SUBSCRIPTION_ID))).limit(1)
  if (existing?.number === normalized && (!normalized || existing.enabled)) return
  await smsCheckNumberFree(normalized, existing?.id)
  if (existing) {
    await db.update(schema.smsNumbers).set({ number: normalized, ...(normalized ? { enabled: true } : {}), updatedAt: new Date() })
      .where(eq(schema.smsNumbers.id, existing.id))
    return
  }
  if (!normalized) return
  await smsSyncLines(deviceId, [{ subscriptionId: SMS_IOS_LINE_SUBSCRIPTION_ID, number: normalized, carrier: 'iPhone', slot: null }], { enabled: true })
}

/** Forgets the phone's push registration (there is no foreign key into push). */
async function dropPush(id: string) {
  if (!smsPush) return
  try {
    await smsPush.removePushDevicesOfOwner({ type: SMS_PUSH_OWNER_TYPE, id })
  }
  catch (error) {
    console.warn(`[@frigear-nu/sms] could not remove the push devices of phone ${id}`, error)
  }
}

/** Revokes the phone's token: it stops working at once, and the phone must be paired again. Its queue fails over. */
export async function smsRevokeDevice(id: string, event?: H3Event): Promise<SmsDeviceDto> {
  const { db, schema } = useSmsDb()
  await smsGetDeviceOr404(id)
  const [updated] = await db.update(schema.smsDevices).set({ secretHash: null, revokedAt: new Date(), online: false, pushDeviceId: null, updatedAt: new Date() })
    .where(eq(schema.smsDevices.id, id)).returning()
  await dropPush(id)
  await failoverQueueOf(id, 'device_revoked', event)
  return toSmsDeviceDto(updated as DeviceRow)
}

export async function smsDeleteDevice(id: string, event?: H3Event): Promise<void> {
  const { db, schema } = useSmsDb()
  await smsGetDeviceOr404(id)
  await failoverQueueOf(id, 'device_deleted', event)
  await db.delete(schema.smsDevices).where(eq(schema.smsDevices.id, id))
  await dropPush(id)
}

/** Moves the messages waiting for a phone on to other numbers. */
async function failoverQueueOf(deviceId: string, reason: string, event?: H3Event) {
  const { db, schema } = useSmsDb()
  const lines = await db.select({ id: schema.smsNumbers.id }).from(schema.smsNumbers).where(eq(schema.smsNumbers.deviceId, deviceId))
  if (!lines.length) return
  const waiting = await db.select({ id: schema.smsOutbox.id }).from(schema.smsOutbox)
    .where(and(inArray(schema.smsOutbox.numberId, lines.map(line => line.id)), inArray(schema.smsOutbox.status, ['queued', 'claimed'])))
  for (const row of waiting) await smsFailover(row.id, reason, event)
}

// --- Pairing and unlock codes --------------------------------------------------------------------------------------

/**
 * A one-time code for a phone, valid 10 minutes: `pair` hands the phone its token (`POST /api/sms/pair`), `unlock` lets
 * it change its channels. An older unused code of the same purpose stops working.
 */
export async function smsCreatePairing(event: H3Event, deviceId: string, purpose: SmsPairingPurpose, createdById: number | null): Promise<SmsPairingDto> {
  const { db, schema } = useSmsDb()
  const code = randomToken(24)
  const expiresAt = new Date(Date.now() + SMS_PAIRING_TTL_MS)
  await db.delete(schema.smsPairings).where(and(eq(schema.smsPairings.deviceId, deviceId), eq(schema.smsPairings.purpose, purpose), isNull(schema.smsPairings.usedAt)))
  await db.insert(schema.smsPairings).values({ id: newId('smq'), codeHash: await sha256Hex(code), deviceId, purpose, expiresAt, usedAt: null, createdById, createdAt: new Date() })
  const server = getRequestURL(event, { xForwardedHost: true, xForwardedProto: true }).origin
  return { code, purpose, expiresAt: isoDate(expiresAt), qr: JSON.stringify({ server, code, purpose }) }
}

/** Uses a code once: answers its phone, or 400 `invalid_code` (unknown, expired, used, another purpose or phone). */
async function consumeCode(code: string, purpose: SmsPairingPurpose, deviceId?: string): Promise<string> {
  const { db, schema } = useSmsDb()
  const conditions = [eq(schema.smsPairings.codeHash, await sha256Hex(code)), eq(schema.smsPairings.purpose, purpose), isNull(schema.smsPairings.usedAt), gt(schema.smsPairings.expiresAt, new Date())]
  if (deviceId) conditions.push(eq(schema.smsPairings.deviceId, deviceId))
  const [used] = await db.update(schema.smsPairings).set({ usedAt: new Date() }).where(and(...conditions)).returning({ deviceId: schema.smsPairings.deviceId })
  if (!used) throw apiError(400, 'invalid_code', 'This code is not valid: it expired, was used already, or belongs to another phone.')
  return used.deviceId
}

/** The hash a phone's token is stored and looked up by. */
export const smsHashDeviceToken = (token: string): Promise<string> => sha256Hex(token)

/** Gives a phone a new token (the old one stops working) and marks it online. */
async function issueToken(deviceId: string, input: { platform?: SmsDevicePlatform, name?: string }): Promise<{ token: string, row: DeviceRow }> {
  const { db, schema } = useSmsDb()
  const token = `${SMS_DEVICE_TOKEN_PREFIX}${randomToken(32)}`
  const now = new Date()
  const [row] = await db.update(schema.smsDevices).set({
    secretHash: await smsHashDeviceToken(token),
    revokedAt: null,
    online: true,
    lastSeenAt: now,
    updatedAt: now,
    ...(input.platform ? { platform: input.platform } : {}),
    ...(input.name ? { name: input.name } : {}),
  }).where(eq(schema.smsDevices.id, deviceId)).returning()
  return { token, row: row as DeviceRow }
}

export type SmsPairInput = {
  code?: string
  name?: string
  platform: SmsDevicePlatform
  operationId?: string | null
  lines?: SmsDeviceLine[]
}

/**
 * Pairs a phone: with a `pair` code (the QR an admin showed), or, without one, as a signed-in admin (`pairedById`),
 * which adds a new phone. Answers the phone's token once; only its hash is stored.
 */
export async function smsPairDevice(input: SmsPairInput, admin: { userId: number } | null): Promise<SmsPairResultDto> {
  let deviceId: string
  if (input.code) {
    deviceId = await consumeCode(input.code, 'pair')
  }
  else {
    if (!admin) throw apiError(401, 'unauthorized', 'Pair with a code, or sign in as an admin.')
    if (!input.name) throw badRequest('Name the phone.', { field: 'name' })
    deviceId = (await smsCreateDevice({ name: input.name, operationId: input.operationId ?? null }, admin.userId)).id
  }
  const { token, row } = await issueToken(deviceId, { platform: input.platform, ...(input.code && input.name ? { name: input.name } : {}) })
  if (input.lines?.length) await smsSyncLines(deviceId, input.lines)
  return { token, device: toSmsDeviceDto(row), numbers: await smsNumberDtos({ deviceId }) }
}

/**
 * An unlock code for a phone's settings, for an admin signed in on the phone (OAuth, `sms:pair`): the phone sends it
 * with `PATCH /api/sms/device/channels` and keeps neither.
 */
export async function smsUnlockCode(event: H3Event, deviceId: string, userId: number): Promise<SmsPairingDto> {
  const row = await smsGetDeviceOr404(deviceId)
  if (!row.secretHash || row.revokedAt) throw apiError(409, 'not_paired', 'This phone is not paired.')
  return smsCreatePairing(event, deviceId, 'unlock', userId)
}

/** Changes a phone's channels with an unlock code an admin made for it. */
export async function smsChangeDeviceChannels(deviceId: string, code: string, channels: Partial<SmsDeviceChannels>): Promise<SmsDeviceDto> {
  await consumeCode(code, 'unlock', deviceId)
  return smsUpdateDevice(deviceId, { channels })
}

/** The phone of a token (`smd_…`), when it is paired and not revoked. */
export async function smsDeviceOfToken(token: string): Promise<DeviceRow | undefined> {
  if (!token.startsWith(SMS_DEVICE_TOKEN_PREFIX)) return undefined
  const { db, schema } = useSmsDb()
  const [row] = await db.select().from(schema.smsDevices)
    .where(and(eq(schema.smsDevices.secretHash, await smsHashDeviceToken(token)), isNull(schema.smsDevices.revokedAt))).limit(1)
  return row as DeviceRow | undefined
}

// --- What a paired phone does ------------------------------------------------------------------------------------

/**
 * Stores the SIM lines a phone reports (by subscription id). A new line starts disabled, for an admin to check, label and
 * enable; a known one gets the number its SIM reports when it had none.
 */
export async function smsSyncLines(deviceId: string, lines: SmsDeviceLine[], options: { enabled?: boolean } = {}): Promise<void> {
  const { db, schema } = useSmsDb()
  const existing = await db.select().from(schema.smsNumbers).where(eq(schema.smsNumbers.deviceId, deviceId))
  const bySubscription = new Map(existing.map(row => [row.simSubscriptionId, row]))
  for (const line of lines.slice(0, 8)) {
    const number = normalizeSmsNumber(line.number ?? '')
    const known = bySubscription.get(line.subscriptionId)
    if (known) {
      if (number && !known.number) {
        await db.update(schema.smsNumbers).set({ number, updatedAt: new Date() }).where(eq(schema.smsNumbers.id, known.id)).catch(() => undefined)
      }
      continue
    }
    const now = new Date()
    const label = [line.carrier, line.slot !== null && line.slot !== undefined ? `SIM ${line.slot + 1}` : null].filter(Boolean).join(' · ') || null
    await db.insert(schema.smsNumbers).values({
      id: newId('smn'),
      providerId: SMS_DEVICE_PROVIDER_ID,
      deviceId,
      number,
      label,
      simSubscriptionId: line.subscriptionId,
      canSend: true,
      canReceive: true,
      operationId: null,
      isDefault: false,
      priority: 100,
      enabled: options.enabled ?? false,
      rateLimit: SMS_DEVICE_DEFAULT_RATE_LIMIT,
      createdAt: now,
      updatedAt: now,
    }).onConflictDoNothing()
  }
}

/** A heartbeat: the phone is online (fires `sms:device:status` when it was not), and reports its lines. */
export async function smsDeviceHeartbeat(deviceId: string, input: { lines?: SmsDeviceLine[], platform?: SmsDevicePlatform }): Promise<SmsDeviceStateDto> {
  const { db, schema } = useSmsDb()
  const before = await smsGetDeviceOr404(deviceId)
  const now = new Date()
  const [row] = await db.update(schema.smsDevices).set({ online: true, lastSeenAt: now, updatedAt: now, ...(input.platform ? { platform: input.platform } : {}) })
    .where(eq(schema.smsDevices.id, deviceId)).returning()
  if (!before.online) await smsFireDeviceStatus(deviceId, 'online')
  if (input.lines) await smsSyncLines(deviceId, input.lines)
  const numbers = await smsNumberDtos({ deviceId })
  const lineIds = numbers.map(number => number.id)
  const [waiting] = lineIds.length
    ? await db.select({ total: count() }).from(schema.smsOutbox).where(and(inArray(schema.smsOutbox.numberId, lineIds), eq(schema.smsOutbox.status, 'queued')))
    : [{ total: 0 }]
  return { device: toSmsDeviceDto(row as DeviceRow), numbers, queued: Number(waiting?.total ?? 0) }
}

export async function smsFireDeviceStatus(deviceId: string, status: 'online' | 'offline'): Promise<void> {
  try {
    await useNitroApp().hooks.callHook('sms:device:status', { deviceId, status })
  }
  catch (error) {
    console.error('[@frigear-nu/sms] an sms:device:status listener failed', error)
  }
}

/** Claims the messages waiting for the phone's enabled lines (at most `limit`), oldest first. */
export async function smsDeviceClaim(deviceId: string, limit = 20): Promise<SmsDeviceOutboxItemDto[]> {
  const { db, schema } = useSmsDb()
  const lines = await db.select().from(schema.smsNumbers).where(eq(schema.smsNumbers.deviceId, deviceId))
  if (!lines.length) return []
  const byId = new Map(lines.map(line => [line.id, line]))
  const now = new Date()
  await db.update(schema.smsDevices).set({ online: true, lastSeenAt: now }).where(eq(schema.smsDevices.id, deviceId))
  const waiting = await db.select({ id: schema.smsOutbox.id }).from(schema.smsOutbox)
    .where(and(inArray(schema.smsOutbox.numberId, [...byId.keys()]), eq(schema.smsOutbox.status, 'queued')))
    .orderBy(asc(schema.smsOutbox.createdAt)).limit(Math.min(Math.max(limit, 1), 50))
  if (!waiting.length) return []
  // Only rows still queued: a second claim at the same moment gets the others.
  const claimed = await db.update(schema.smsOutbox).set({ status: 'claimed', claimedAt: now, updatedAt: now })
    .where(and(inArray(schema.smsOutbox.id, waiting.map(row => row.id)), eq(schema.smsOutbox.status, 'queued'))).returning()
  return claimed.map(row => ({
    id: row.id,
    to: row.to,
    body: row.body,
    from: row.fromNumber ?? '',
    numberId: row.numberId!,
    simSubscriptionId: byId.get(row.numberId!)?.simSubscriptionId ?? null,
  }))
}

/**
 * What became of a message the phone claimed: `sent` and `delivered` fire their hooks, `failed` moves it on to the next
 * number (failover). Only for the phone's own messages; 404 otherwise.
 */
export async function smsDeviceResult(event: H3Event, deviceId: string, id: string, result: { status: 'sent' | 'delivered' | 'failed', error?: string }): Promise<void> {
  const { db, schema } = useSmsDb()
  const [row] = await db.select({ id: schema.smsOutbox.id, status: schema.smsOutbox.status, deviceId: schema.smsNumbers.deviceId, to: schema.smsOutbox.to, fromNumber: schema.smsOutbox.fromNumber, source: schema.smsOutbox.source, topic: schema.smsOutbox.topic, ref: schema.smsOutbox.ref })
    .from(schema.smsOutbox).innerJoin(schema.smsNumbers, eq(schema.smsNumbers.id, schema.smsOutbox.numberId))
    .where(eq(schema.smsOutbox.id, id)).limit(1)
  if (!row || row.deviceId !== deviceId) throw notFound('No such message for this phone.')
  // An iPhone sends through Shortcuts' Send Message, which knows nothing of delivery: its results stop at `sent`.
  const platform = (await smsFindDevice(deviceId))?.platform
  if (platform === 'ios' && result.status === 'delivered') result = { status: 'sent' }
  if (result.status === 'failed') {
    if (row.status === 'claimed' || row.status === 'queued') await smsFailover(id, result.error?.slice(0, 500) || 'device_failed', event)
    return
  }
  if (row.status === 'claimed' || row.status === 'queued') {
    // The phone has no provider message id: the outbox id stands in, so its delivery report finds the row.
    await db.update(schema.smsOutbox).set({ status: 'sent', externalId: id, error: null, updatedAt: new Date() }).where(eq(schema.smsOutbox.id, id))
    await smsFireMessageHook('sms:sent', { id, to: row.to, from: row.fromNumber, source: row.source, topic: row.topic, ref: row.ref, providerId: SMS_DEVICE_PROVIDER_ID })
  }
  if (result.status === 'delivered') await smsApplyStatus(SMS_DEVICE_PROVIDER_ID, [{ externalId: id, status: 'delivered' }])
}
