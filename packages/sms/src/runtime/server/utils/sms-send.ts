import type { H3Event } from 'h3'
import { getRequestURL } from 'h3'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { apiError, badRequest, isoDate } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import type { SendSmsInput, SendSmsResult, SmsMessageContext, SmsOutboxDto, SmsOutboxStatus, SmsProviderRuntime, SmsStatusUpdate } from '../../../types'
import { normalizeSmsNumber } from '../../utils/phone'
import type { SmsRouteNumber } from '../../utils/routing'
import { smsRoute } from '../../utils/routing'
import { smsApi } from '../../utils/api'
import { smsHasDatabase, useSmsDb } from './sms-db'
import { SMS_DEVICE_PROVIDER_ID, smsAdapterOf, smsListProviders } from './sms-providers'
import { smsRouteNumbers } from './sms-numbers'
import { smsWakeDevice } from './sms-push'

/** The longest text `sendSms` takes (ten SMS segments). */
export const SMS_MAX_BODY_LENGTH = 1600

/** A message on its way: an outbox row, or the same fields in memory without the database. */
type Pending = {
  id: string
  to: string
  body: string
  source: string | null
  topic: string | null
  ref: string | null
  fromRequested: string | null
  operationId: string | null
  failover: boolean
  broadcastId: string | null
  triedNumberIds: string[]
  attempts: number
  error: string | null
}

type OutboxRow = {
  price: string | null
  currency: string | null
  id: string
  numberId: string | null
  fromNumber: string | null
  to: string
  body: string
  source: string | null
  topic: string | null
  ref: string | null
  status: string
  providerId: string | null
  externalId: string | null
  attempts: number
  triedNumberIds: string[]
  fromRequested: string | null
  operationId: string | null
  failover: boolean
  broadcastId: string | null
  error: string | null
  createdAt: Date
  updatedAt: Date
}

export function toSmsOutboxDto(row: OutboxRow): SmsOutboxDto {
  return {
    id: row.id,
    direction: 'out',
    price: row.price,
    currency: row.currency,
    to: row.to,
    from: row.fromNumber,
    numberId: row.numberId,
    body: row.body,
    source: row.source,
    topic: row.topic,
    ref: row.ref,
    status: row.status as SmsOutboxStatus,
    providerId: row.providerId,
    externalId: row.externalId,
    attempts: row.attempts,
    triedNumberIds: row.triedNumberIds ?? [],
    broadcastId: row.broadcastId,
    error: row.error,
    createdAt: isoDate(row.createdAt),
    updatedAt: isoDate(row.updatedAt),
  }
}

const hooks = () => useNitroApp().hooks

/** Fires `sms:sent`, `sms:delivered` or `sms:failed`; a listener's error is logged, never the sender's problem. */
export async function smsFireMessageHook(name: 'sms:sent' | 'sms:delivered' | 'sms:failed', ctx: SmsMessageContext): Promise<void> {
  try {
    await hooks().callHook(name, ctx)
  }
  catch (error) {
    console.error(`[@frigear-nu/sms] a ${name} listener failed`, error)
  }
}

const errorText = (error: unknown): string => {
  const data = (error as { data?: { message?: unknown } } | undefined)?.data
  if (data && typeof data.message === 'string') return data.message.slice(0, 500)
  return (error instanceof Error ? error.message : String(error)).slice(0, 500)
}

/** The URL providers report delivery to, when the request tells the origin. */
function statusUrlOf(event: H3Event | undefined, providerId: string): string | undefined {
  if (!event) return undefined
  try {
    return new URL(smsApi.webhooks.status(providerId), getRequestURL(event, { xForwardedHost: true, xForwardedProto: true }).origin).toString()
  }
  catch {
    return undefined
  }
}

async function updateOutbox(id: string, changes: Record<string, unknown>) {
  if (!smsHasDatabase()) return
  const { db, schema } = useSmsDb()
  await db.update(schema.smsOutbox).set({ ...changes, updatedAt: new Date() }).where(eq(schema.smsOutbox.id, id))
}

const resultOf = (pending: Pending, status: SmsOutboxStatus, number: SmsRouteNumber | null, extra: { providerId?: string | null, externalId?: string | null } = {}): SendSmsResult => ({
  id: pending.id,
  status,
  numberId: number?.id ?? null,
  providerId: extra.providerId ?? number?.providerId ?? null,
  externalId: extra.externalId ?? null,
  error: status === 'failed' ? pending.error : null,
})

/**
 * Routes and sends one message: tries the candidates of `smsRoute` in order until one takes it. An API provider sends
 * at once (`sent`); a phone's line queues it for the phone to claim (`queued`, failover later in `sms:sweep`). When
 * nothing can send, the message fails (`sms:failed`), unless phones were only throttled: then it stays queued.
 */
async function dispatch(pending: Pending, event?: H3Event): Promise<SendSmsResult> {
  const [numbers, providers] = await Promise.all([smsRouteNumbers(pending.source), smsListProviders()])
  const byProvider = new Map<string, SmsProviderRuntime>(providers.map(provider => [provider.id, provider]))
  const route = smsRoute(numbers, { from: pending.fromRequested, operationId: pending.operationId, source: pending.source, failover: pending.failover, tried: pending.triedNumberIds })

  for (const number of route.candidates) {
    pending.triedNumberIds = [...pending.triedNumberIds, number.id]
    pending.attempts++
    const now = new Date()
    if (number.deviceId) {
      // A phone's line: queued for the phone, which claims it (`sms:sweep` moves on when it does not).
      await updateOutbox(pending.id, { numberId: number.id, fromNumber: number.number, providerId: SMS_DEVICE_PROVIDER_ID, status: 'queued', queuedAt: now, claimedAt: null, attempts: pending.attempts, triedNumberIds: pending.triedNumberIds })
      await smsWakeDevice(event, number.deviceId)
      return resultOf(pending, 'queued', number, { providerId: SMS_DEVICE_PROVIDER_ID })
    }
    const provider = byProvider.get(number.providerId)
    const adapter = provider ? smsAdapterOf(provider.type) : undefined
    if (!provider || !adapter) continue
    try {
      const sent = await adapter.send({ event, provider, number, message: { id: pending.id, to: pending.to, body: pending.body }, statusUrl: statusUrlOf(event, provider.id) })
      if ('queued' in sent && sent.queued) {
        await updateOutbox(pending.id, { numberId: number.id, fromNumber: number.number, providerId: provider.id, status: 'queued', queuedAt: now, attempts: pending.attempts, triedNumberIds: pending.triedNumberIds, error: null })
        return resultOf(pending, 'queued', number)
      }
      const externalId = 'externalId' in sent ? sent.externalId ?? null : null
      await updateOutbox(pending.id, { numberId: number.id, fromNumber: number.number, providerId: provider.id, status: 'sent', externalId, ...('cost' in sent ? sent.cost : {}), queuedAt: now, attempts: pending.attempts, triedNumberIds: pending.triedNumberIds, error: null })
      await smsFireMessageHook('sms:sent', { id: pending.id, to: pending.to, from: number.number, source: pending.source, topic: pending.topic, ref: pending.ref, providerId: provider.id })
      return resultOf(pending, 'sent', number, { externalId })
    }
    catch (error) {
      pending.error = errorText(error)
      console.warn(`[@frigear-nu/sms] ${provider.id} could not send ${pending.id}: ${pending.error}`)
      await updateOutbox(pending.id, { attempts: pending.attempts, triedNumberIds: pending.triedNumberIds, error: pending.error })
    }
  }

  if (route.throttled && !pending.triedNumberIds.length) {
    // Every phone that could send is at its bulk limit: the next `sms:deliver` run tries again.
    await updateOutbox(pending.id, { numberId: null, status: 'queued' })
    return resultOf(pending, 'queued', null)
  }
  pending.error ||= route.unknownFrom ? 'unknown_from' : 'no_route'
  await updateOutbox(pending.id, { status: 'failed', error: pending.error, attempts: pending.attempts, triedNumberIds: pending.triedNumberIds })
  await smsFireMessageHook('sms:failed', { id: pending.id, to: pending.to, from: null, source: pending.source, topic: pending.topic, ref: pending.ref, providerId: null, error: pending.error })
  return resultOf(pending, 'failed', null)
}

const pendingOf = (row: OutboxRow): Pending => ({
  id: row.id,
  to: row.to,
  body: row.body,
  source: row.source,
  topic: row.topic,
  ref: row.ref,
  fromRequested: row.fromRequested,
  operationId: row.operationId,
  failover: row.failover,
  broadcastId: row.broadcastId,
  triedNumberIds: row.triedNumberIds ?? [],
  attempts: row.attempts,
  error: row.error,
})

/**
 * Sends a text message and answers its outbox id. Routing: `from` (a number or number id) if given, else the
 * operation's default send number, else enabled send numbers by priority; on a provider error, the next number
 * (`failover: false` with `from` stops after it). With the database every message is an `sms_outbox` row, a phone's
 * line queues it for the phone, and `defer` leaves it to the `sms:deliver` task. Without it, config providers send at
 * once and nothing is stored.
 *
 * Throws 400 `invalid_number` for a `to` that is not E.164 and 400 for an empty body. A message nothing could send
 * answers `status: 'failed'` (and fires `sms:failed`); it does not throw.
 */
export async function sendSms(input: SendSmsInput): Promise<SendSmsResult> {
  const to = normalizeSmsNumber(input.to)
  if (!to) throw apiError(400, 'invalid_number', 'The recipient must be a number in international format, e.g. +4512345678.', { field: 'to' })
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (!body) throw badRequest('The message is empty.', { field: 'body' })
  if (body.length > SMS_MAX_BODY_LENGTH) throw badRequest(`The message is longer than ${SMS_MAX_BODY_LENGTH} characters.`, { field: 'body' })

  const pending: Pending = {
    id: newId('smo'),
    to,
    body,
    source: input.source ?? null,
    topic: input.topic ?? null,
    ref: input.ref ?? null,
    fromRequested: input.from?.trim() || null,
    operationId: input.operationId ?? null,
    failover: input.failover !== false,
    broadcastId: input.broadcastId ?? null,
    triedNumberIds: [],
    attempts: 0,
    error: null,
  }
  if (smsHasDatabase()) {
    const { db, schema } = useSmsDb()
    const now = new Date()
    await db.insert(schema.smsOutbox).values({
      id: pending.id,
      numberId: null,
      fromNumber: null,
      to,
      body,
      source: pending.source,
      topic: pending.topic,
      ref: pending.ref,
      status: 'queued',
      providerId: null,
      externalId: null,
      attempts: 0,
      triedNumberIds: [],
      fromRequested: pending.fromRequested,
      operationId: pending.operationId,
      failover: pending.failover,
      broadcastId: pending.broadcastId,
      error: null,
      createdAt: now,
      updatedAt: now,
    })
    if (input.defer) return resultOf(pending, 'queued', null)
  }
  return dispatch(pending, input.event)
}

/**
 * Moves a message on to its next number after its current one failed (a phone reported a failure or did not claim it
 * in time). Without failover, or without another number, it fails.
 */
export async function smsFailover(id: string, error: string, event?: H3Event): Promise<SendSmsResult | null> {
  const { db, schema } = useSmsDb()
  const [row] = await db.select().from(schema.smsOutbox).where(eq(schema.smsOutbox.id, id)).limit(1)
  if (!row || row.status === 'sent' || row.status === 'delivered' || row.status === 'failed') return null
  const pending = pendingOf(row as OutboxRow)
  pending.error = error
  if (!pending.failover) {
    await updateOutbox(id, { status: 'failed', error })
    await smsFireMessageHook('sms:failed', { id, to: row.to, from: row.fromNumber, source: row.source, topic: row.topic, ref: row.ref, providerId: row.providerId, error })
    return resultOf(pending, 'failed', null)
  }
  await updateOutbox(id, { numberId: null, status: 'queued', claimedAt: null, error })
  return dispatch(pending, event)
}

/** Sends the deferred messages (no number picked yet), oldest first: what `sms:deliver` runs. */
export async function smsDeliverPending(options: { limit?: number, event?: H3Event } = {}): Promise<{ processed: number, sent: number, queued: number, failed: number }> {
  const { db, schema } = useSmsDb()
  const rows = await db.select().from(schema.smsOutbox)
    .where(and(eq(schema.smsOutbox.status, 'queued'), isNull(schema.smsOutbox.numberId)))
    .orderBy(asc(schema.smsOutbox.createdAt)).limit(options.limit ?? 100)
  const counts = { processed: 0, sent: 0, queued: 0, failed: 0 }
  for (const row of rows) {
    counts.processed++
    const result = await dispatch(pendingOf(row as OutboxRow), options.event)
    if (result.status === 'failed') counts.failed++
    else if (result.status === 'queued') counts.queued++
    else counts.sent++
    // Phones at their limit stay queued: the rest of this batch would be throttled too.
    if (result.status === 'queued' && !result.numberId) break
  }
  return counts
}

/**
 * Applies delivery reports of a provider (its status webhook, or a phone's result): `sent`, `delivered` or `failed`,
 * matched by the provider's message id. A delivered message never goes back to sent. Fires the matching hook.
 */
export async function smsApplyStatus(providerId: string, updates: SmsStatusUpdate[]): Promise<number> {
  if (!smsHasDatabase() || !updates.length) return 0
  const { db, schema } = useSmsDb()
  let applied = 0
  for (const update of updates) {
    const [row] = await db.select().from(schema.smsOutbox)
      .where(and(eq(schema.smsOutbox.providerId, providerId), eq(schema.smsOutbox.externalId, update.externalId))).limit(1)
    if (!row) continue
    if (row.status === update.status || row.status === 'delivered' || (row.status === 'failed' && update.status !== 'delivered')) {
      if (update.cost && (row.price !== update.cost.price || row.currency !== update.cost.currency)) {
        await updateOutbox(row.id, update.cost)
        applied++
      }
      continue
    }
    await updateOutbox(row.id, { status: update.status, ...update.cost, ...(update.error ? { error: update.error.slice(0, 500) } : {}) })
    applied++
    const ctx: SmsMessageContext = { id: row.id, to: row.to, from: row.fromNumber, source: row.source, topic: row.topic, ref: row.ref, providerId, ...(update.error ? { error: update.error } : {}) }
    await smsFireMessageHook(update.status === 'sent' ? 'sms:sent' : update.status === 'delivered' ? 'sms:delivered' : 'sms:failed', ctx)
  }
  return applied
}

/** The outbox rows of these ids, for routes that answer them. */
export async function smsOutboxRows(ids: string[]): Promise<SmsOutboxDto[]> {
  if (!ids.length || !smsHasDatabase()) return []
  const { db, schema } = useSmsDb()
  const rows = await db.select().from(schema.smsOutbox).where(inArray(schema.smsOutbox.id, ids))
  return rows.map(row => toSmsOutboxDto(row as OutboxRow))
}
