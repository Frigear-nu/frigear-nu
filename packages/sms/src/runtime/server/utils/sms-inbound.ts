import type { H3Event } from 'h3'
import { and, eq } from 'drizzle-orm'
import { isoDate } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import type { SmsCost, SmsInboundDto, SmsReceivedContext } from '../../../types'
import { normalizeSmsNumber } from '../../utils/phone'
import { smsHasDatabase, useSmsDb } from './sms-db'
import { smsListNumbers } from './sms-numbers'

/** How long a provider message id is remembered without the database (webhook retries come within minutes). */
const DEDUPE_TTL_MS = 24 * 60 * 60_000

export type SmsReceiveInput = {
  cost?: SmsCost
  providerId: string
  externalId: string
  from: string
  to: string
  body: string
  receivedAt?: Date | string
  /** The phone it arrived on, and its line. */
  deviceId?: string | null
  numberId?: string | null
}

export type SmsReceiveResult = { status: 'received', id: string } | { status: 'duplicate', id: string | null }

type InboundRow = { price: string | null, currency: string | null, id: string, numberId: string | null, to: string, from: string, body: string, providerId: string, externalId: string, receivedAt: Date }

export function toSmsInboundDto(row: InboundRow): SmsInboundDto {
  return {
    id: row.id,
    direction: 'in',
    price: row.price,
    currency: row.currency,
    to: row.to,
    from: row.from,
    numberId: row.numberId,
    body: row.body,
    providerId: row.providerId,
    externalId: row.externalId,
    receivedAt: isoDate(row.receivedAt),
  }
}

/** A sender as stored: E.164 when it is a number, else as sent (an alphanumeric sender id). */
const senderOf = (from: string) => normalizeSmsNumber(from) ?? from.trim().slice(0, 32)

/**
 * Stores a received message once per provider message id and fires `sms:received` (after it is stored). A retry of
 * the same message answers `duplicate` and fires nothing. Without the database the id is remembered in Nitro storage
 * (`sms`) for a day instead.
 */
export async function smsReceive(event: H3Event | undefined, input: SmsReceiveInput): Promise<SmsReceiveResult> {
  const to = normalizeSmsNumber(input.to) ?? input.to.trim()
  const from = senderOf(input.from)
  const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date()
  const numbers = await smsListNumbers()
  const number = (input.numberId ? numbers.find(item => item.id === input.numberId) : undefined)
    ?? numbers.find(item => item.number === to && (!input.deviceId || item.deviceId === input.deviceId))
  const id = newId('smi')
  let operationId = number?.operationId ?? null

  if (smsHasDatabase()) {
    const { db, schema } = useSmsDb()
    const [row] = await db.insert(schema.smsInbound).values({
      id,
      numberId: number?.id ?? null,
      to: number?.number ?? to,
      from,
      body: input.body,
      ...input.cost,
      providerId: input.providerId,
      externalId: input.externalId,
      deviceId: input.deviceId ?? null,
      receivedAt: Number.isNaN(receivedAt.getTime()) ? new Date() : receivedAt,
      createdAt: new Date(),
    }).onConflictDoNothing().returning({ id: schema.smsInbound.id })
    if (!row) {
      if (input.cost) {
        await db.update(schema.smsInbound).set(input.cost).where(and(eq(schema.smsInbound.providerId, input.providerId), eq(schema.smsInbound.externalId, input.externalId)))
      }
      return { status: 'duplicate', id: null }
    }
    if (!operationId && input.deviceId) {
      const [device] = await db.select({ operationId: schema.smsDevices.operationId }).from(schema.smsDevices).where(eq(schema.smsDevices.id, input.deviceId)).limit(1)
      operationId = device?.operationId ?? null
    }
  }
  else {
    const storage = useStorage('sms')
    const key = `inbound:${input.providerId}:${input.externalId}`.replace(/[^\w:.-]/g, '_')
    const seen = await storage.getItem<{ id: string, at: number }>(key)
    if (seen && seen.at > Date.now() - DEDUPE_TTL_MS) return { status: 'duplicate', id: seen.id }
    await storage.setItem(key, { id, at: Date.now() })
  }

  const ctx: SmsReceivedContext = {
    id,
    to: number?.number ?? to,
    from,
    body: input.body,
    receivedAt: Number.isNaN(receivedAt.getTime()) ? new Date() : receivedAt,
    providerId: input.providerId,
    numberId: number?.id ?? null,
    deviceId: input.deviceId ?? number?.deviceId ?? null,
    operationId,
    event,
  }
  try {
    await useNitroApp().hooks.callHook('sms:received', ctx)
  }
  catch (error) {
    console.error('[@frigear-nu/sms] an sms:received listener failed', error)
  }
  return { status: 'received', id }
}
