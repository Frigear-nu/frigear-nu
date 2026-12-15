import { and, count, eq, gte, inArray, isNotNull, notInArray } from 'drizzle-orm'
import { badRequest, conflict, isoDate, notFound } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import type { SmsDeviceChannels, SmsDevicePlatform, SmsNumberDto, SmsNumberInput, SmsNumberRuntime, SmsSendNumberDto } from '../../../types'
import { normalizeSmsNumber, normalizeSmsSender } from '../../utils/phone'
import type { SmsRouteNumber } from '../../utils/routing'
import { SMS_ONE_OFF_SOURCES, smsIsBulkSource, smsNumberUsable } from '../../utils/routing'
import { smsHasDatabase, useSmsDb } from './sms-db'
import { SMS_DEVICE_PROVIDER_ID, smsConfigNumbers, smsListProviders, smsProviderConfigured } from './sms-providers'

type NumberRow = {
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
  createdAt: Date
}

const rowToRuntime = (row: NumberRow): SmsNumberRuntime => ({
  id: row.id,
  providerId: row.providerId,
  deviceId: row.deviceId,
  number: row.number,
  label: row.label,
  simSubscriptionId: row.simSubscriptionId,
  canSend: row.canSend,
  canReceive: row.canReceive,
  operationId: row.operationId,
  isDefault: row.isDefault,
  priority: row.priority,
  enabled: row.enabled,
  rateLimit: row.rateLimit,
  source: 'db',
})

export function toSmsNumberDto(number: SmsNumberRuntime, createdAt?: Date | null): SmsNumberDto {
  return { ...number, createdAt: isoDate(createdAt) }
}

/** Every number: config providers' and database ones (API numbers and phone lines). */
export async function smsListNumbers(): Promise<SmsNumberRuntime[]> {
  const list = smsConfigNumbers()
  if (!smsHasDatabase()) return list
  const { db, schema } = useSmsDb()
  const rows = await db.select().from(schema.smsNumbers)
  return [...list, ...rows.map(row => rowToRuntime(row as NumberRow))]
}

/** Every number as the admin sees it, config ones first. */
export async function smsNumberDtos(filter: { deviceId?: string } = {}): Promise<SmsNumberDto[]> {
  const list: SmsNumberDto[] = filter.deviceId ? [] : smsConfigNumbers().map(number => toSmsNumberDto(number))
  if (!smsHasDatabase()) return list
  const { db, schema } = useSmsDb()
  const rows = await db.select().from(schema.smsNumbers)
    .where(filter.deviceId ? eq(schema.smsNumbers.deviceId, filter.deviceId) : undefined)
  rows.sort((a, b) => a.priority - b.priority || (a.deviceId ?? '').localeCompare(b.deviceId ?? '') || (a.simSubscriptionId ?? 0) - (b.simSubscriptionId ?? 0) || (a.number ?? '').localeCompare(b.number ?? ''))
  return [...list, ...rows.map(row => toSmsNumberDto(rowToRuntime(row as NumberRow), row.createdAt))]
}

/** The numbers with what routing needs: their provider's state, their phone, and recent bulk sends of phones. */
export async function smsRouteNumbers(source?: string | null): Promise<SmsRouteNumber[]> {
  const [numbers, providers] = await Promise.all([smsListNumbers(), smsListProviders()])
  const byProvider = new Map(providers.map(provider => [provider.id, provider]))
  const devices = new Map<string, { platform: SmsDevicePlatform | null, online: boolean, active: boolean, notifySms: boolean }>()
  const recent = new Map<string, number>()
  if (smsHasDatabase()) {
    const { db, schema } = useSmsDb()
    const deviceIds = [...new Set(numbers.map(number => number.deviceId).filter((id): id is string => !!id))]
    if (deviceIds.length) {
      const rows = await db.select().from(schema.smsDevices).where(inArray(schema.smsDevices.id, deviceIds))
      for (const row of rows) {
        devices.set(row.id, {
          platform: (row.platform as SmsDevicePlatform | null) ?? null,
          online: row.online,
          active: !!row.secretHash && !row.revokedAt,
          notifySms: (row.channels as SmsDeviceChannels | null)?.notifySms !== false,
        })
      }
      if (smsIsBulkSource(source)) {
        const since = new Date(Date.now() - 30 * 60_000)
        const lines = numbers.filter(number => number.deviceId).map(number => number.id)
        const counts = await db.select({ numberId: schema.smsOutbox.numberId, total: count() }).from(schema.smsOutbox)
          .where(and(inArray(schema.smsOutbox.numberId, lines), isNotNull(schema.smsOutbox.source), notInArray(schema.smsOutbox.source, [...SMS_ONE_OFF_SOURCES]), gte(schema.smsOutbox.queuedAt, since)))
          .groupBy(schema.smsOutbox.numberId)
        for (const entry of counts) if (entry.numberId) recent.set(entry.numberId, Number(entry.total))
      }
    }
  }
  return numbers.map((number) => {
    const provider = byProvider.get(number.providerId)
    const providerReady = !!provider && provider.enabled && (provider.type === 'device' || smsProviderConfigured(provider))
    return {
      ...number,
      providerReady,
      providerPriority: provider?.priority ?? 100,
      device: number.deviceId ? devices.get(number.deviceId) ?? null : null,
      recentBulk: recent.get(number.id) ?? 0,
    }
  })
}

/**
 * The numbers a message can go out from now, the default first, then by priority: enabled send numbers with a number,
 * whose provider is ready (a phone's line: its phone paired). The choices of a "From" picker.
 */
export async function smsSendNumberDtos(): Promise<SmsSendNumberDto[]> {
  const numbers = (await smsRouteNumbers()).filter(number => smsNumberUsable(number) && !!number.number)
  numbers.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.priority - b.priority || a.providerPriority - b.providerPriority || a.id.localeCompare(b.id))
  return numbers.map(number => ({ id: number.id, number: number.number!, label: number.label, operationId: number.operationId, isDefault: number.isDefault }))
}

/** Checks a number's provider: it must exist and not be the phones' provider (phones report their own lines). */
async function checkProvider(providerId: string) {
  if (providerId === SMS_DEVICE_PROVIDER_ID) throw badRequest('Phone lines are added by pairing the phone.', { field: 'providerId' })
  const providers = await smsListProviders()
  if (!providers.some(provider => provider.id === providerId)) throw badRequest('Unknown SMS provider.', { field: 'providerId' })
}

function checkNumber(value: string | null | undefined, phoneLine = false): string | null {
  if (value === null || value === undefined || value === '') return null
  const number = phoneLine ? normalizeSmsNumber(value) : normalizeSmsSender(value)
  if (!number) throw badRequest('Enter an international phone number or a valid provider sender ID.', { field: 'number' })
  return number
}

/** 409 when another number (config or database) has it already. */
export async function smsCheckNumberFree(number: string | null, exceptId?: string) {
  if (!number) return
  const taken = (await smsListNumbers()).some(item => item.number === number && item.id !== exceptId)
  if (taken) throw conflict('Another provider or phone has this number already.', { field: 'number' })
}

export async function smsCreateNumber(input: SmsNumberInput): Promise<SmsNumberDto> {
  await checkProvider(input.providerId)
  const number = checkNumber(input.number)
  if (!number) throw badRequest('A number is required.', { field: 'number' })
  await smsCheckNumberFree(number)
  const { db, schema } = useSmsDb()
  const now = new Date()
  const [row] = await db.insert(schema.smsNumbers).values({
    id: newId('smn'),
    providerId: input.providerId,
    deviceId: null,
    number,
    label: input.label ?? null,
    simSubscriptionId: null,
    canSend: input.canSend ?? true,
    canReceive: number.startsWith('+') && (input.canReceive ?? true),
    operationId: input.operationId ?? null,
    isDefault: input.isDefault ?? false,
    priority: input.priority ?? 100,
    enabled: input.enabled ?? true,
    rateLimit: input.rateLimit ?? null,
    createdAt: now,
    updatedAt: now,
  }).returning()
  return toSmsNumberDto(rowToRuntime(row as NumberRow), row!.createdAt)
}

/** Changes a database number (an API number or a phone line). A phone line keeps its phone and provider. */
export async function smsUpdateNumber(id: string, patch: Partial<SmsNumberInput>): Promise<SmsNumberDto> {
  const { db, schema } = useSmsDb()
  const [row] = await db.select().from(schema.smsNumbers).where(eq(schema.smsNumbers.id, id)).limit(1)
  if (!row) throw notFound('No such SMS number, or it is set in nuxt.config.')
  const changes: Partial<typeof schema.smsNumbers.$inferInsert> = { updatedAt: new Date() }
  if (patch.providerId !== undefined && patch.providerId !== row.providerId) {
    if (row.deviceId) throw badRequest('A phone line stays with its phone.', { field: 'providerId' })
    await checkProvider(patch.providerId)
    changes.providerId = patch.providerId
  }
  if (patch.number !== undefined) {
    const number = checkNumber(patch.number, !!row.deviceId)
    if (!number && !row.deviceId) throw badRequest('A number is required.', { field: 'number' })
    await smsCheckNumberFree(number, id)
    changes.number = number
  }
  if (patch.label !== undefined) changes.label = patch.label
  if (patch.canSend !== undefined) changes.canSend = patch.canSend
  if (patch.canReceive !== undefined) changes.canReceive = patch.canReceive
  const sender = patch.number === undefined ? row.number : changes.number
  if (sender && !sender.startsWith('+')) changes.canReceive = false
  if (patch.operationId !== undefined) changes.operationId = patch.operationId
  if (patch.isDefault !== undefined) changes.isDefault = patch.isDefault
  if (patch.priority !== undefined) changes.priority = patch.priority
  if (patch.enabled !== undefined) changes.enabled = patch.enabled
  if (patch.rateLimit !== undefined) changes.rateLimit = patch.rateLimit
  const [updated] = await db.update(schema.smsNumbers).set(changes).where(eq(schema.smsNumbers.id, id)).returning()
  return toSmsNumberDto(rowToRuntime(updated as NumberRow), updated!.createdAt)
}

export async function smsDeleteNumber(id: string): Promise<void> {
  const { db, schema } = useSmsDb()
  const [row] = await db.delete(schema.smsNumbers).where(eq(schema.smsNumbers.id, id)).returning({ id: schema.smsNumbers.id })
  if (!row) throw notFound('No such SMS number, or it is set in nuxt.config.')
}
