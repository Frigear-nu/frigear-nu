import type { H3Event } from 'h3'
import { schema } from '@nuxthub/db'
import { getTableColumns } from 'drizzle-orm'
import { isoDate } from '@frigear-nu/module-kit/server'
import type { AdminUserDto, ProfileDto, UserRef, UsersDtoKind, UsersDtoRow } from '../../../types'

/** The columns the DTOs read; `emailVerifiedAt` and `lastLoginAt` come from other modules' extensions. */
type UserRowLike = {
  id: number
  name: string
  nickname?: string | null
  email: string
  avatar?: string | null
  phone?: string | null
  locale?: string | null
  emailVerifiedAt?: Date | number | string | null
  lastLoginAt?: Date | number | string | null
  createdAt: Date | number | string
}

/** The credential columns no user read outside sign-in needs. */
const USERS_SECRET_COLUMNS = new Set(['password', 'sessionVersion'])

/**
 * Every column of the merged `users` table (the host's and other modules' extensions included) except the credentials
 * (`password`, `sessionVersion`), for `db.select(usersRowColumns())`. Reads that hand rows to `users:dto` (or to another
 * module's hook) select these, so extension columns arrive without a second query.
 */
export function usersRowColumns() {
  const columns = getTableColumns(schema.users) as Record<string, unknown>
  return Object.fromEntries(Object.entries(columns).filter(([key]) => !USERS_SECRET_COLUMNS.has(key))) as typeof schema.users._.columns
}

/** `row` without its credential columns: what `users:dto` hands to listeners. */
const withoutSecrets = (row: unknown): UsersDtoRow =>
  Object.fromEntries(Object.entries(row as object).filter(([key]) => !USERS_SECRET_COLUMNS.has(key))) as UsersDtoRow

/**
 * Lets `users:dto` listeners add their fields to `dtos` (built from `rows`, in the same order), once for the whole batch,
 * and answers `dtos`. Every response carrying user DTOs passes through it.
 */
export async function extendUsersDtos<T extends AdminUserDto | ProfileDto | UserRef>(
  event: H3Event | undefined,
  kind: UsersDtoKind,
  rows: readonly unknown[],
  dtos: T[],
): Promise<T[]> {
  if (!dtos.length) return dtos
  await useNitroApp().hooks.callHook('users:dto', { event, kind, rows: rows.map(withoutSecrets), dtos })
  return dtos
}

/**
 * A stored user as the users admin returns it: an allowlist (never the password hash or other modules' columns). `pii`
 * (the caller holds `users:pii`) adds the phone number. Other modules' fields come through `users:dto`
 * (`toAdminUserDtos`).
 */
export function toAdminUserDto(user: UserRowLike, options: { pii?: boolean } = {}): AdminUserDto {
  return {
    id: user.id,
    name: user.name,
    nickname: user.nickname ?? null,
    email: user.email,
    avatar: user.avatar ?? null,
    ...(options.pii ? { phone: user.phone ?? null } : {}),
    emailVerifiedAt: isoDate(user.emailVerifiedAt),
    lastLoginAt: isoDate(user.lastLoginAt),
    createdAt: isoDate(user.createdAt),
  }
}

/** `toAdminUserDto` for each row, then `users:dto` (`kind: 'admin'`) for the batch. */
export const toAdminUserDtos = (event: H3Event, users: UserRowLike[], options: { pii?: boolean } = {}): Promise<AdminUserDto[]> =>
  extendUsersDtos(event, 'admin', users, users.map(user => toAdminUserDto(user, options)))

/** One user's `toAdminUserDtos`. */
export const toAdminUserDtoExtended = async (event: H3Event, user: UserRowLike, options: { pii?: boolean } = {}): Promise<AdminUserDto> =>
  (await toAdminUserDtos(event, [user], options))[0]!

type ProfileRowLike = Pick<UserRowLike, 'name' | 'nickname' | 'email' | 'avatar' | 'phone' | 'locale' | 'emailVerifiedAt'> & { id: number | string }

/** The signed-in user's own profile, as the self-service routes return it (without `users:dto`: see `toProfileDtoExtended`). */
export function toProfileDto(user: ProfileRowLike): ProfileDto {
  return {
    id: Number(user.id),
    name: user.name,
    nickname: user.nickname ?? null,
    email: user.email,
    avatar: user.avatar ?? null,
    phone: user.phone ?? null,
    locale: user.locale ?? null,
    emailVerifiedAt: isoDate(user.emailVerifiedAt),
  }
}

/** `toProfileDto`, then `users:dto` (`kind: 'profile'`). `user` is the full row, so listeners see their columns. */
export const toProfileDtoExtended = async (event: H3Event, user: ProfileRowLike): Promise<ProfileDto> =>
  (await extendUsersDtos(event, 'profile', [user], [toProfileDto(user)]))[0]!
