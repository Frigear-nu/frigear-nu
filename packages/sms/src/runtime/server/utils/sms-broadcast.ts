import type { H3Event } from 'h3'
import { desc, eq, inArray } from 'drizzle-orm'
import { choicesStore, recipientStore } from '#notify/stores'
import type { Grant } from '@frigear-nu/auth/grants'
import { apiError, inChunks, isoDate, validationError } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import type { SmsBroadcastAudience, SmsBroadcastDto, SmsBroadcastInput, SmsBroadcastPreviewDto } from '../../../types'
import { SMS_BROADCAST_TOPIC } from '../../utils'
import { normalizeSmsNumber } from '../../utils/phone'
import { smsNumberMatches } from '../../utils/routing'
import { useSmsDb } from './sms-db'
import { smsListNumbers } from './sms-numbers'
import { SMS_MAX_BODY_LENGTH } from './sms-send'

// The light mass send of the admin: the members of some grants (roles, teams, operations, ...) and typed numbers, each
// number once. A person's phone comes from notify's recipient store, and their choice for the `sms.broadcast` topic is
// honoured. Messages are deferred outbox rows the `sms:deliver` task sends in batches. Marketing-style sends with
// unsubscribe links are `@frigear-nu/campaigns`' job.

type Recipients = { numbers: string[], noPhone: number, optedOut: number }

/** Whether the user has SMS on for `sms.broadcast` (the topic's default, on, until they choose). */
async function smsOn(userId: number): Promise<boolean> {
  if (!choicesStore) return true
  const choice = (await choicesStore.readChoices(userId))[SMS_BROADCAST_TOPIC]
  return choice?.sms !== false
}

/**
 * The numbers an audience stands for. Grants are checked first (400 for an unknown kind, a reference that does not
 * exist, and `public` or `signed-in`).
 */
export async function smsBroadcastRecipients(event: H3Event, audience: SmsBroadcastAudience): Promise<Recipients> {
  const numbers = new Set<string>()
  let noPhone = 0
  let optedOut = 0
  const typed = audience.numbers ?? []
  const invalid = typed.filter(value => !normalizeSmsNumber(value))
  if (invalid.length) throw validationError(invalid.map(value => ({ path: ['audience', 'numbers'], message: `${value} is not a number in international format.` })))
  for (const value of typed) numbers.add(normalizeSmsNumber(value)!)
  if (audience.grants?.length) {
    const grants = await grantsValidate(event, audience.grants as Grant[], { field: 'audience' })
    if (grants.some(grant => grant.kind === 'public' || grant.kind === 'signed-in')) {
      throw validationError([{ path: ['audience', 'grants'], message: 'An SMS cannot go to everyone: name the roles, teams or people instead.' }])
    }
    const ids = (await grantsMembers(event, grants)).filter(id => /^\d+$/.test(id)).map(Number)
    for (const userId of new Set(ids)) {
      const recipient = recipientStore ? await recipientStore.findRecipient(userId) : null
      const phone = normalizeSmsNumber(recipient?.phone ?? '')
      if (!phone) {
        noPhone++
        continue
      }
      if (!await smsOn(userId)) {
        optedOut++
        continue
      }
      numbers.add(phone)
    }
  }
  return { numbers: [...numbers].sort(), noPhone, optedOut }
}

export async function smsBroadcastPreview(event: H3Event, audience: SmsBroadcastAudience): Promise<SmsBroadcastPreviewDto> {
  const { numbers, noPhone, optedOut } = await smsBroadcastRecipients(event, audience)
  return { recipients: numbers.length, noPhone, optedOut }
}

type BroadcastRow = { id: string, body: string, fromRequested: string | null, audience: SmsBroadcastAudience, total: number, createdById: number | null, createdAt: Date }

async function toDtos(rows: BroadcastRow[]): Promise<SmsBroadcastDto[]> {
  if (!rows.length) return []
  const { db, schema } = useSmsDb()
  const statuses = await inChunks(rows.map(row => row.id), ids => db.select({ broadcastId: schema.smsOutbox.broadcastId, status: schema.smsOutbox.status }).from(schema.smsOutbox).where(inArray(schema.smsOutbox.broadcastId, ids)))
  return rows.map((row) => {
    const own = statuses.filter(entry => entry.broadcastId === row.id)
    return {
      id: row.id,
      body: row.body,
      from: row.fromRequested,
      audience: row.audience,
      total: row.total,
      sent: own.filter(entry => entry.status === 'sent' || entry.status === 'delivered').length,
      failed: own.filter(entry => entry.status === 'failed').length,
      queued: own.filter(entry => entry.status === 'queued' || entry.status === 'claimed').length,
      createdById: row.createdById,
      createdAt: isoDate(row.createdAt),
    }
  })
}

/** The latest broadcasts with their counts. */
export async function smsListBroadcasts(limit = 20): Promise<SmsBroadcastDto[]> {
  const { db, schema } = useSmsDb()
  const rows = await db.select().from(schema.smsBroadcasts).orderBy(desc(schema.smsBroadcasts.createdAt)).limit(limit)
  return toDtos(rows as BroadcastRow[])
}

/**
 * Starts a broadcast: one deferred outbox row per number, sent by `sms:deliver`. An explicit `from` is the sender's
 * decision (no failover); automatic prefers API providers and throttles phones. 400 `audience_not_resolved` when it
 * reaches nobody.
 */
export async function smsCreateBroadcast(event: H3Event, input: SmsBroadcastInput, createdById: number | null): Promise<SmsBroadcastDto> {
  const body = input.body.trim()
  if (!body) throw validationError([{ path: ['body'], message: 'Write the message.' }])
  if (body.length > SMS_MAX_BODY_LENGTH) throw validationError([{ path: ['body'], message: `At most ${SMS_MAX_BODY_LENGTH} characters.` }])
  const from = input.from?.trim() || null
  if (from) {
    const known = (await smsListNumbers()).some(number => number.canSend && number.enabled && smsNumberMatches(number, from))
    if (!known) throw validationError([{ path: ['from'], message: 'Pick a number that can send.' }])
  }
  const { numbers } = await smsBroadcastRecipients(event, input.audience)
  if (!numbers.length) throw apiError(400, 'audience_not_resolved', 'Nobody in this audience can get an SMS: they have no phone number, or turned SMS off.')

  const { db, schema } = useSmsDb()
  const id = newId('smb')
  const now = new Date()
  const [row] = await db.insert(schema.smsBroadcasts).values({ id, body, fromRequested: from, audience: input.audience, total: numbers.length, createdById, createdAt: now }).returning()
  // D1 binds at most 100 parameters per statement: an outbox row has 20 columns.
  for (let start = 0; start < numbers.length; start += 4) {
    await db.insert(schema.smsOutbox).values(numbers.slice(start, start + 4).map(to => ({
      id: newId('smo'),
      numberId: null,
      fromNumber: null,
      to,
      body,
      source: 'sms-broadcast',
      topic: null,
      ref: id,
      status: 'queued',
      providerId: null,
      externalId: null,
      attempts: 0,
      triedNumberIds: [],
      fromRequested: from,
      operationId: null,
      failover: !from,
      broadcastId: id,
      error: null,
      queuedAt: null,
      claimedAt: null,
      createdAt: now,
      updatedAt: now,
    })))
  }
  const [dto] = await toDtos([row as BroadcastRow])
  return dto!
}

export async function smsFindBroadcast(id: string): Promise<SmsBroadcastDto | undefined> {
  const { db, schema } = useSmsDb()
  const [row] = await db.select().from(schema.smsBroadcasts).where(eq(schema.smsBroadcasts.id, id)).limit(1)
  return row ? (await toDtos([row as BroadcastRow]))[0] : undefined
}
