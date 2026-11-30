import { and, eq, isNotNull, lt, notInArray, or } from 'drizzle-orm'
import { useSmsDb } from './sms-db'
import { SMS_DEVICE_PROVIDER_ID, smsRuntimeConfig } from './sms-providers'
import { smsFailover } from './sms-send'
import { smsFireDeviceStatus } from './sms-devices'

/** A claimed message without a result after this long goes back in the queue. */
const STALE_CLAIM_MS = 10 * 60_000
/** Claims a message may go stale before routing moves on. */
const MAX_CLAIMS = 3

export type SmsSweepResult = { timedOut: number, requeued: number, offline: number, pruned: number }

/**
 * What `sms:sweep` runs (every minute by default):
 * - a message a phone did not claim within `claimTimeoutSeconds` fails over to the next number;
 * - a claim without a result after 10 minutes goes back in the queue (after 3 claims it fails over);
 * - a phone without a heartbeat for `offlineAfterMinutes` is offline (`sms:device:status`);
 * - messages and pairing codes older than `retentionDays` are deleted.
 */
export async function smsSweep(options: { now?: Date } = {}): Promise<SmsSweepResult> {
  const { db, schema } = useSmsDb()
  const config = smsRuntimeConfig()
  const now = options.now ?? new Date()
  const result: SmsSweepResult = { timedOut: 0, requeued: 0, offline: 0, pruned: 0 }
  const outbox = schema.smsOutbox

  const unclaimed = await db.select({ id: outbox.id }).from(outbox)
    .where(and(eq(outbox.status, 'queued'), eq(outbox.providerId, SMS_DEVICE_PROVIDER_ID), isNotNull(outbox.numberId), lt(outbox.queuedAt, new Date(now.getTime() - config.claimTimeoutSeconds * 1000))))
  for (const row of unclaimed) {
    await smsFailover(row.id, 'claim_timeout')
    result.timedOut++
  }

  const stale = await db.select({ id: outbox.id, attempts: outbox.attempts }).from(outbox)
    .where(and(eq(outbox.status, 'claimed'), lt(outbox.claimedAt, new Date(now.getTime() - STALE_CLAIM_MS))))
  for (const row of stale) {
    if (row.attempts >= MAX_CLAIMS) {
      await smsFailover(row.id, 'claim_stale')
      result.timedOut++
      continue
    }
    await db.update(outbox).set({ status: 'queued', claimedAt: null, queuedAt: now, attempts: row.attempts + 1, updatedAt: now })
      .where(and(eq(outbox.id, row.id), eq(outbox.status, 'claimed')))
    result.requeued++
  }

  const silent = await db.update(schema.smsDevices).set({ online: false, updatedAt: now })
    .where(and(eq(schema.smsDevices.online, true), or(lt(schema.smsDevices.lastSeenAt, new Date(now.getTime() - config.offlineAfterMinutes * 60_000)), isNotNull(schema.smsDevices.revokedAt))))
    .returning({ id: schema.smsDevices.id })
  for (const device of silent) await smsFireDeviceStatus(device.id, 'offline')
  result.offline = silent.length

  if (config.retentionDays !== false && Number(config.retentionDays) > 0) {
    const cutoff = new Date(now.getTime() - Number(config.retentionDays) * 86_400_000)
    const oldOut = await db.delete(outbox).where(and(lt(outbox.createdAt, cutoff), notInArray(outbox.status, ['queued', 'claimed']))).returning({ id: outbox.id })
    const oldIn = await db.delete(schema.smsInbound).where(lt(schema.smsInbound.receivedAt, cutoff)).returning({ id: schema.smsInbound.id })
    result.pruned = oldOut.length + oldIn.length
  }
  await db.delete(schema.smsPairings).where(lt(schema.smsPairings.expiresAt, new Date(now.getTime() - 86_400_000)))
  return result
}
