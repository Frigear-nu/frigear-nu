import { adapters, types } from '#sms/server-registry'
import { eq } from 'drizzle-orm'
import { badRequest, isoDate, notFound } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import type { SmsConfigProvider, SmsNumberRuntime, SmsProviderAdapter, SmsProviderDto, SmsProviderInput, SmsProviderRuntime, SmsRuntimeConfig } from '../../../types'
import { normalizeSmsSender } from '../../utils/phone'
import { smsHasDatabase, useSmsDb } from './sms-db'
import { smsOpenSecrets, smsSealSecrets } from './sms-secrets'

/** The id (and type) of the one provider behind paired phones. */
export const SMS_DEVICE_PROVIDER_ID = 'device'

export const smsRuntimeConfig = (): SmsRuntimeConfig => useRuntimeConfig().sms as SmsRuntimeConfig

/** The adapter of a provider type; `undefined` for a type nobody registered. */
export const smsAdapterOf = (type: string): SmsProviderAdapter | undefined => adapters[type]

const asText = (value: unknown): string => typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''

const asNumber = (value: unknown, fallback: number): number => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : fallback
}

const asBoolean = (value: unknown, fallback: boolean): boolean => {
  if (typeof value === 'boolean') return value
  if (value === 'false' || value === '0') return false
  if (value === 'true' || value === '1') return true
  return fallback
}

/** Whether every required setting of the type has a value. */
export function smsProviderConfigured(provider: Pick<SmsProviderRuntime, 'type' | 'config' | 'secrets'>): boolean {
  const info = types[provider.type]
  if (!info) return false
  return info.configSchema.every(field => !field.required || !!(field.secret ? provider.secrets[field.key] : provider.config[field.key]))
}

/** Splits a provider's settings into settings and secrets by its type's fields (unknown keys are dropped). */
function splitSettings(type: string, values: Record<string, unknown>) {
  const config: Record<string, string> = {}
  const secrets: Record<string, string> = {}
  for (const field of types[type]?.configSchema ?? []) {
    const value = asText(values[field.key]).trim()
    if (!value) continue
    if (field.secret) secrets[field.key] = value
    else config[field.key] = value
  }
  return { config, secrets }
}

/** The numbers of a config provider: a list, or comma separated (env). */
function configNumbers(value: SmsConfigProvider['numbers']): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  return list.map(normalizeSmsSender).filter((number): number is string => !!number)
}

/** Providers of `nuxt.config` / env, read-only. A provider of an unregistered type is left out (and logged once). */
export function smsConfigProviders(): Array<SmsProviderRuntime & { numbers: string[] }> {
  const providers: Array<SmsProviderRuntime & { numbers: string[] }> = []
  for (const [id, raw] of Object.entries(smsRuntimeConfig().providers ?? {})) {
    if (!raw || typeof raw !== 'object') continue
    const type = asText(raw.type)
    if (!types[type] || type === 'device') {
      warnOnce(`type:${id}`, `[@frigear-nu/sms] Provider "${id}" in sms.providers has the unknown type "${type}": left out.`)
      continue
    }
    const { config, secrets } = splitSettings(type, raw)
    providers.push({
      id,
      type,
      name: asText(raw.name) || id,
      config,
      secrets,
      priority: asNumber(raw.priority, 100),
      enabled: asBoolean(raw.enabled, true),
      source: 'config',
      numbers: configNumbers(raw.numbers),
    })
  }
  return providers
}

const warned = new Set<string>()
function warnOnce(key: string, message: string) {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

/** The numbers of config providers: every one sends and receives, in the provider's priority. */
export function smsConfigNumbers(): SmsNumberRuntime[] {
  return smsConfigProviders().flatMap(provider => provider.numbers.map(number => ({
    id: `${provider.id}:${number}`,
    providerId: provider.id,
    deviceId: null,
    number,
    label: null,
    simSubscriptionId: null,
    canSend: true,
    canReceive: number.startsWith('+'),
    operationId: null,
    isDefault: false,
    priority: provider.priority,
    enabled: true,
    rateLimit: null,
    source: 'config' as const,
  })))
}

type ProviderRow = { id: string, type: string, name: string, config: Record<string, string>, secretsEnc: string | null, priority: number, enabled: boolean, createdAt: Date, updatedAt: Date }

async function rowToRuntime(row: ProviderRow): Promise<SmsProviderRuntime & { secretsReadable: boolean }> {
  const secrets = await smsOpenSecrets(row.id, row.secretsEnc)
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    config: row.config ?? {},
    secrets: secrets ?? {},
    priority: row.priority,
    enabled: row.enabled,
    source: 'db',
    secretsReadable: secrets !== null,
  }
}

/** The provider behind paired phones, there whenever the database is. */
function deviceProvider(): SmsProviderRuntime {
  return { id: SMS_DEVICE_PROVIDER_ID, type: 'device', name: 'Phones', config: {}, secrets: {}, priority: 100, enabled: true, source: 'config' }
}

/** Every provider: config ones, the phones' one and database ones (secrets decrypted). */
export async function smsListProviders(): Promise<SmsProviderRuntime[]> {
  const list: SmsProviderRuntime[] = smsConfigProviders().map(({ numbers: _numbers, ...provider }) => provider)
  if (!smsHasDatabase()) return list
  const { db, schema } = useSmsDb()
  list.push(deviceProvider())
  const rows = await db.select().from(schema.smsProviders)
  for (const row of rows) {
    const { secretsReadable, ...provider } = await rowToRuntime(row as ProviderRow)
    // A secret that no longer opens (the key changed) makes the provider unusable rather than sending without it.
    list.push(secretsReadable ? provider : { ...provider, enabled: false })
  }
  return list
}

/** One provider by id (config, phones or database); 404 when there is none. */
export async function smsGetProvider(id: string): Promise<SmsProviderRuntime> {
  const provider = (await smsListProviders()).find(item => item.id === id)
  if (!provider) throw notFound('No such SMS provider.')
  return provider
}

export function toSmsProviderDto(provider: SmsProviderRuntime, row?: { createdAt: Date, updatedAt: Date }): SmsProviderDto {
  return {
    id: provider.id,
    type: provider.type,
    name: provider.name,
    config: provider.config,
    secretsSet: Object.keys(provider.secrets).filter(key => !!provider.secrets[key]).sort(),
    priority: provider.priority,
    enabled: provider.enabled,
    source: provider.source,
    configured: provider.type === 'device' || smsProviderConfigured(provider),
    createdAt: isoDate(row?.createdAt),
    updatedAt: isoDate(row?.updatedAt),
  }
}

/** Every provider as the admin sees it. */
export async function smsProviderDtos(): Promise<SmsProviderDto[]> {
  const providers = await smsListProviders()
  let rows: Array<{ id: string, createdAt: Date, updatedAt: Date }> = []
  if (smsHasDatabase()) {
    const { db, schema } = useSmsDb()
    const table = schema.smsProviders
    rows = await db.select({ id: table.id, createdAt: table.createdAt, updatedAt: table.updatedAt }).from(table)
  }
  const byId = new Map(rows.map(row => [row.id, row]))
  return providers.map(provider => toSmsProviderDto(provider, byId.get(provider.id)))
}

/** Checks a provider input against its type: 400 for an unknown or non-creatable type. */
function checkType(type: string) {
  const info = types[type]
  if (!info || !info.creatable) throw badRequest(`Unknown SMS provider type "${type}".`, { field: 'type' })
}

/** Adds a database provider; its secrets are sealed (501 `not_configured` without a key). */
export async function smsCreateProvider(input: SmsProviderInput): Promise<SmsProviderDto> {
  checkType(input.type)
  const { db, schema } = useSmsDb()
  const id = newId('smp')
  const { config, secrets } = splitSettings(input.type, { ...input.config, ...input.secrets })
  const secretsEnc = Object.keys(secrets).length ? await smsSealSecrets(id, secrets) : null
  const now = new Date()
  const [row] = await db.insert(schema.smsProviders).values({
    id,
    type: input.type,
    name: input.name,
    config,
    secretsEnc,
    priority: input.priority ?? 100,
    enabled: input.enabled ?? true,
    source: 'db',
    createdAt: now,
    updatedAt: now,
  }).returning()
  const runtime = await rowToRuntime(row as ProviderRow)
  return toSmsProviderDto(runtime, row)
}

/** Changes a database provider. A secret left out (or empty) keeps its stored value; config providers are read-only. */
export async function smsUpdateProvider(id: string, patch: Partial<Omit<SmsProviderInput, 'type'>>): Promise<SmsProviderDto> {
  const { db, schema } = useSmsDb()
  const [row] = await db.select().from(schema.smsProviders).where(eq(schema.smsProviders.id, id)).limit(1)
  if (!row) throw notFound('No such SMS provider, or it is set in nuxt.config.')
  const current = await rowToRuntime(row as ProviderRow)
  const changes: Partial<typeof schema.smsProviders.$inferInsert> = { updatedAt: new Date() }
  if (patch.name !== undefined) changes.name = patch.name
  if (patch.priority !== undefined) changes.priority = patch.priority
  if (patch.enabled !== undefined) changes.enabled = patch.enabled
  if (patch.config !== undefined) changes.config = splitSettings(row.type, patch.config).config
  if (patch.secrets !== undefined) {
    const next = { ...current.secrets, ...splitSettings(row.type, patch.secrets).secrets }
    changes.secretsEnc = Object.keys(next).length ? await smsSealSecrets(id, next) : null
  }
  const [updated] = await db.update(schema.smsProviders).set(changes).where(eq(schema.smsProviders.id, id)).returning()
  return toSmsProviderDto(await rowToRuntime(updated as ProviderRow), updated)
}

/** Deletes a database provider and its numbers. */
export async function smsDeleteProvider(id: string): Promise<void> {
  const { db, schema } = useSmsDb()
  const [row] = await db.delete(schema.smsProviders).where(eq(schema.smsProviders.id, id)).returning({ id: schema.smsProviders.id })
  if (!row) throw notFound('No such SMS provider, or it is set in nuxt.config.')
  await db.delete(schema.smsNumbers).where(eq(schema.smsNumbers.providerId, id))
}
