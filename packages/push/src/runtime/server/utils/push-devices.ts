import { db, schema } from '@nuxthub/db'
import { and, desc, eq, isNull, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { apiError, isoDate } from '@frigear-nu/module-kit/server'
import { sha256Hex } from '@frigear-nu/module-kit/crypto'
import type { PushDeviceDto, PushDeviceOwner, PushPlatform, PushProvider, PushRuntimeConfig, RegisterDeviceInput } from '../../../types'
import { isPushProvider, resolveDeviceProvider, resolveIosProvider } from '../../providers/config'
import { newId } from '@frigear-nu/module-kit/id'

type DeviceRow = typeof schema.pushDevices.$inferSelect

export function toPushDeviceDto(row: DeviceRow): PushDeviceDto {
  return {
    id: row.id,
    userId: row.userId,
    owner: row.ownerType && row.ownerId ? { type: row.ownerType, id: row.ownerId } : null,
    platform: row.platform as PushPlatform,
    provider: isPushProvider(row.provider) ? row.provider : null,
    appId: row.appId,
    locale: row.locale,
    lastSeenAt: isoDate(row.lastSeenAt),
    createdAt: isoDate(row.createdAt),
    revokedAt: isoDate(row.revokedAt),
  }
}

const newDeviceId = () => newId('psd')

/**
 * `push.ios`, or its default (`apns`) while the setting is invalid: a bad setting is logged at startup and must not
 * make every registration fail. Registering again after the fix stores the right provider.
 */
function iosProviderOf(config: PushRuntimeConfig): PushProvider {
  try {
    return resolveIosProvider(config)
  }
  catch {
    return 'apns'
  }
}

/** SHA-256 (hex) of an installation secret: the only form it is stored in. */
export const hashPushInstallationSecret = (secret: string): Promise<string> => sha256Hex(secret)

/** Who a device is registered to: a user, or another owner (`ownerType` + `ownerId`, no user). */
type DeviceHolder = { userId: number, ownerType: null, ownerId: null } | { userId: null, ownerType: string, ownerId: string }

const userHolder = (userId: number): DeviceHolder => ({ userId, ownerType: null, ownerId: null })

function ownerHolder(owner: PushDeviceOwner): DeviceHolder {
  if (!owner.type || !owner.id || owner.type === 'user') {
    throw new Error(`[@frigear-nu/push] Invalid push device owner ${JSON.stringify(owner)}: it needs an id and a type other than "user".`)
  }
  return { userId: null, ownerType: owner.type, ownerId: owner.id }
}

/** The rows of `holder`. */
function heldBy(holder: DeviceHolder): SQL {
  const table = schema.pushDevices
  return holder.userId !== null
    ? eq(table.userId, holder.userId)
    : and(eq(table.ownerType, holder.ownerType), eq(table.ownerId, holder.ownerId))!
}

async function upsertPushDevice(event: H3Event, holder: DeviceHolder, input: RegisterDeviceInput): Promise<PushDeviceDto> {
  const now = new Date()
  // `platform` is `ios` or `android` here (the route refuses `web`), so a provider always resolves.
  const provider: PushProvider = resolveDeviceProvider(input, iosProviderOf(useRuntimeConfig().push as PushRuntimeConfig)) ?? 'fcm'
  const secretHash = input.secret ? await hashPushInstallationSecret(input.secret) : null
  const table = schema.pushDevices
  // One statement, so two owners cannot race for a token: the existing row is only updated when it is the caller's, or
  // when the caller proves it holds the installation (same secret).
  const owned = secretHash ? or(heldBy(holder), eq(table.secretHash, secretHash)) : heldBy(holder)
  const [row] = await db.insert(table).values({
    id: newDeviceId(),
    ...holder,
    platform: input.platform,
    token: input.token,
    provider,
    appId: input.appId ?? null,
    locale: input.locale ?? null,
    secretHash,
    failures: 0,
    lastSeenAt: now,
    createdAt: now,
  }).onConflictDoUpdate({
    target: table.token,
    set: {
      ...holder,
      platform: input.platform,
      provider,
      appId: input.appId ?? null,
      locale: input.locale ?? null,
      lastSeenAt: now,
      revokedAt: null,
      failures: 0,
      // Without a secret the row keeps the one it is bound to.
      ...(secretHash ? { secretHash } : {}),
    },
    setWhere: owned,
  }).returning()
  if (!row) throw apiError(409, 'device_owned', 'This device is registered to another account.')
  if (input.replaces && input.replaces !== input.token && input.secret) {
    // Only the caller's own device of this installation: a token of another owner, or bound to another secret, stays.
    await removeHeldDeviceByToken(holder, input.replaces, input.secret)
  }
  const device = toPushDeviceDto(row)
  await useNitroApp().hooks.callHook('push:device:registered', { event, device })
  return device
}

/**
 * Registers a device for `userId`. Registering is idempotent: the same user registering the same token again (with or
 * without the installation secret) keeps the row and makes it active again. The row is bound to the installation by
 * `input.secret` (stored as a hash): a token that is registered to another user (or owner) moves to this one only when
 * the request carries the same secret (the phone changed hands); otherwise it answers 409 `device_owned` and nothing
 * changes. The provider is stored resolved (what the device said, else FCM on Android and `push.ios` on iOS), and
 * registering again updates it and clears `revokedAt` and the failure count. `input.replaces` is the token the
 * installation registered before (its APNs token, now that it registers its FCM token): the caller's device with it is
 * removed when it is bound to the same secret (or to none), so the installation is not notified twice. Fires
 * `push:device:registered`.
 */
export function registerPushDevice(event: H3Event, userId: number, input: RegisterDeviceInput): Promise<PushDeviceDto> {
  return upsertPushDevice(event, userHolder(userId), input)
}

/**
 * Registers a device that belongs to `owner` instead of a user (a shared phone another module pairs, owner type
 * `sms-device`), with the rules of {@link registerPushDevice}: idempotent per owner, bound to `input.secret`, moved
 * from another owner or user only with that secret (else 409 `device_owned`), `input.replaces` removed, and
 * `push:device:registered` fired (`device.userId` is `null`, `device.owner` is set). The calling module checks that
 * the caller may act for `owner`: push has no routes for these devices. Throws for an owner type `user` or an empty one.
 */
export function registerPushDeviceForOwner(event: H3Event, owner: PushDeviceOwner, input: RegisterDeviceInput): Promise<PushDeviceDto> {
  return upsertPushDevice(event, ownerHolder(owner), input)
}

/** The owner's active devices, newest first. */
export async function listPushDevicesOfOwner(owner: PushDeviceOwner): Promise<PushDeviceDto[]> {
  const rows = await db.select().from(schema.pushDevices)
    .where(and(heldBy(ownerHolder(owner)), isNull(schema.pushDevices.revokedAt)))
    .orderBy(desc(schema.pushDevices.createdAt), desc(schema.pushDevices.lastSeenAt))
  return rows.map(toPushDeviceDto)
}

/**
 * Removes the owner's devices (its record was deleted or revoked: there is no foreign key, so nothing cascades). With
 * `id`, only that device of the owner.
 */
export async function removePushDevicesOfOwner(owner: PushDeviceOwner, id?: string): Promise<void> {
  const held = heldBy(ownerHolder(owner))
  await db.delete(schema.pushDevices).where(id ? and(held, eq(schema.pushDevices.id, id)) : held)
}

/** The user's active devices, newest first. */
export async function listPushDevices(userId: number): Promise<PushDeviceDto[]> {
  const rows = await db.select().from(schema.pushDevices)
    .where(and(eq(schema.pushDevices.userId, userId), isNull(schema.pushDevices.revokedAt)))
    .orderBy(desc(schema.pushDevices.createdAt), desc(schema.pushDevices.lastSeenAt))
  return rows.map(toPushDeviceDto)
}

/** Every device of the user, revoked ones included, newest first (the staff view). */
export async function listAllPushDevices(userId: number): Promise<PushDeviceDto[]> {
  const rows = await db.select().from(schema.pushDevices)
    .where(eq(schema.pushDevices.userId, userId))
    .orderBy(desc(schema.pushDevices.createdAt), desc(schema.pushDevices.lastSeenAt))
  return rows.map(toPushDeviceDto)
}

/** One of the user's own devices, or `undefined` (also for another user's device: nothing is revealed about it). */
export async function findOwnPushDevice(userId: number, id: string): Promise<DeviceRow | undefined> {
  const [row] = await db.select().from(schema.pushDevices)
    .where(and(eq(schema.pushDevices.id, id), eq(schema.pushDevices.userId, userId)))
    .limit(1)
  return row
}

/** Removes the user's device by id. */
export async function removePushDevice(userId: number, id: string): Promise<void> {
  await db.delete(schema.pushDevices).where(and(eq(schema.pushDevices.id, id), eq(schema.pushDevices.userId, userId)))
}

/**
 * Removes the user's device by token, when `secret` is the installation secret it is bound to (or it is bound to none).
 * A token that is unknown, belongs to someone else or is bound to another secret is ignored.
 */
export function removePushDeviceByToken(userId: number, token: string, secret: string): Promise<void> {
  return removeHeldDeviceByToken(userHolder(userId), token, secret)
}

async function removeHeldDeviceByToken(holder: DeviceHolder, token: string, secret: string): Promise<void> {
  const table = schema.pushDevices
  const secretHash = await hashPushInstallationSecret(secret)
  await db.delete(table).where(and(eq(table.token, token), heldBy(holder), or(isNull(table.secretHash), eq(table.secretHash, secretHash))))
}
