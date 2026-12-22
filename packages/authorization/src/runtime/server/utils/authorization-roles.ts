import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, asc, count, eq, inArray, ne, sql } from 'drizzle-orm'
import { chunkParams, inChunks, isoDate } from '@frigear-nu/module-kit/server'
import type { AuthRoleSource, AuthUser } from '@frigear-nu/auth/utils'
import { registry } from '#auth/permissions'
import { table } from '#auth/roles'
import type { AuthorizationAssignedRoleDto, AuthorizationUserRolesDto } from '../../../types'
import type { StoredRole } from '../../utils/assignment'

// Storage of assigned roles (`authorization_user_roles`), shared by the role provider, the admin routes and the
// `users.role` migration. The table has no foreign key to `users`: call `deleteAuthorizationUserRoles` /
// `rekeyAuthorizationUserRoles` when a user is removed or re-keyed.

/** A stored role row. */
export interface AuthorizationUserRoleRow extends StoredRole {
  userId: number
  grantedBy: number | null
  createdAt: Date
}

const userRoles = () => schema.authorizationUserRoles
const meta = () => schema.authorizationMeta

/** Rows of the `users.role` migration go in batches, under sqlite's bound-variable limit. */
const INSERT_CHUNK = 100

/** The user's stored role rows (every source), oldest first. */
export async function listAuthorizationUserRoles(userId: number): Promise<AuthorizationUserRoleRow[]> {
  const rows = await db.select().from(userRoles()).where(eq(userRoles().userId, userId)).orderBy(userRoles().createdAt, userRoles().role)
  return rows as AuthorizationUserRoleRow[]
}

/**
 * The stored roles (every source) of many users, by user id, in one query per chunk of ids (D1 allows 100 bound
 * parameters per query): the role provider's `assignedRolesOf`. A user without rows is left out.
 */
export async function listAuthorizationRolesOf(userIds: readonly number[]): Promise<Map<number, string[]>> {
  const rows = await inChunks([...new Set(userIds)], chunk => db.select({ userId: userRoles().userId, role: userRoles().role })
    .from(userRoles())
    .where(inArray(userRoles().userId, chunk))
    .orderBy(userRoles().createdAt, userRoles().role))
  const byUser = new Map<number, string[]>()
  for (const row of rows) {
    const id = Number(row.userId)
    byUser.set(id, [...(byUser.get(id) ?? []), row.role])
  }
  return byUser
}

/**
 * Replaces the user's rows of one `source` with `roles` (the role provider's `setRoles`; single sign-on passes `sso`).
 * Rows of other sources are never touched: a role already stored under another source stays that row.
 */
export async function setAuthorizationUserRoles(userId: number, roles: readonly string[], options: { source: AuthRoleSource, grantedBy?: number | null }) {
  const wanted = [...new Set(roles.filter(role => typeof role === 'string' && role))]
  const current = await listAuthorizationUserRoles(userId)
  const stale = current.filter(row => row.source === options.source && !wanted.includes(row.role)).map(row => row.role)
  const stored = new Set(current.map(row => row.role))
  const added = wanted.filter(role => !stored.has(role))
  if (stale.length) {
    await db.delete(userRoles()).where(and(eq(userRoles().userId, userId), eq(userRoles().source, options.source), inArray(userRoles().role, stale)))
  }
  if (added.length) {
    await db.insert(userRoles())
      .values(added.map(role => ({ userId, role, source: options.source, grantedBy: options.grantedBy ?? null })))
      .onConflictDoNothing()
  }
}

/** Applies a planned assignment (`planRoleAssignment`): removes non-`sso` rows, adds `manual` rows. */
export async function applyAuthorizationRoleAssignment(userId: number, plan: { add: readonly string[], remove: readonly string[] }, grantedBy: number | null) {
  if (plan.remove.length) {
    await db.delete(userRoles()).where(and(eq(userRoles().userId, userId), ne(userRoles().source, 'sso'), inArray(userRoles().role, [...plan.remove])))
  }
  if (plan.add.length) {
    await db.insert(userRoles())
      .values(plan.add.map(role => ({ userId, role, source: 'manual' as const, grantedBy })))
      .onConflictDoNothing()
  }
}

/** Removes every role row of a user. Call it when the user is deleted (the table has no foreign key). */
export async function deleteAuthorizationUserRoles(userId: number) {
  await db.delete(userRoles()).where(eq(userRoles().userId, userId))
}

/** The statement that points a user's role rows at a new id (`AuthUserStore.changeId`). Pass a transaction as `executor`. */
export function rekeyAuthorizationUserRoles(from: number, to: number, executor: Pick<typeof db, 'update'> = db) {
  return executor.update(userRoles()).set({ userId: to }).where(eq(userRoles().userId, from))
}

/**
 * The users with at least one of `roles` stored (any source), at most `limit` of them, lowest user ids first: the role
 * provider's `holders` (auth's `listRoleHolders` passes the roles inheriting the wanted ones too, and checks effective
 * roles afterwards). Ordered by user id, so a list cut at `limit` is always the same one.
 */
export async function listAuthorizationRoleHolders(roles: readonly string[], limit: number): Promise<number[]> {
  const ids = new Set<number>()
  // In chunks: D1 allows 100 bound parameters per query. Every chunk is read, so the lowest ids win across chunks too.
  // Ordered by user id only: postgres refuses a SELECT DISTINCT ordered by a column it does not select.
  for (const chunk of chunkParams([...new Set(roles)])) {
    const rows = await db.selectDistinct({ userId: userRoles().userId }).from(userRoles()).where(inArray(userRoles().role, chunk))
      .orderBy(asc(userRoles().userId))
      .limit(limit)
    for (const row of rows) ids.add(Number(row.userId))
  }
  return [...ids].sort((a, b) => a - b).slice(0, limit)
}

/** How many users have an assigned row, per role. */
export async function countAuthorizationRoleUsers(): Promise<Map<string, number>> {
  const rows = await db.select({ role: userRoles().role, total: count() }).from(userRoles()).groupBy(userRoles().role)
  return new Map(rows.map(row => [row.role, Number(row.total)]))
}

export function toAuthorizationAssignedRoleDto(row: AuthorizationUserRoleRow): AuthorizationAssignedRoleDto {
  return {
    role: row.role,
    source: row.source,
    grantedBy: row.grantedBy ?? null,
    assignedAt: isoDate(row.createdAt),
    known: Object.hasOwn(table.roles, row.role),
  }
}

/**
 * The roles admin view of a user: stored rows, effective roles and the permissions they hold. `assignable` is what the
 * caller may assign. Pass `event: undefined` right after a change, so nothing cached earlier in the request is reused.
 */
export async function toAuthorizationUserRolesDto(event: H3Event | undefined, user: AuthUser, assignable: string[]): Promise<AuthorizationUserRolesDto> {
  const userId = Number(user.id)
  const [rows, effective, permissions] = await Promise.all([
    listAuthorizationUserRoles(userId),
    getEffectiveRoles(event, user),
    getUserPermissions(event, user),
  ])
  return {
    userId,
    assigned: rows.map(toAuthorizationAssignedRoleDto),
    effective,
    permissions,
    assignable,
  }
}

/** The registry and role table auth compiled at build time. */
export function useAuthorizationAccessTables() {
  return { registry, table }
}

// ---------------------------------------------------------------------------------------------------------------------
// The `users.role` migration
// ---------------------------------------------------------------------------------------------------------------------

/** The `authorization_meta` key recording that `users.role` was copied. */
export const AUTHORIZATION_ROLE_MIGRATION_KEY = 'users-role-migrated'

export interface AuthorizationRoleMigrationResult {
  /** `true` when the marker was already set: nothing was read or copied. */
  skipped: boolean
  /** Rows copied into `authorization_user_roles`. */
  copied: number
  /** Stored role names (copied or already assigned) that are not configured: kept, ignored at runtime. */
  unknown: string[]
}

/**
 * Copies `users.role` (where it is not `'user'`, a default or an `auto` role) into `authorization_user_roles` with
 * source `migrated`, then records a marker in `authorization_meta`, so it never runs again: removing a migrated role
 * cannot bring it back. Idempotent and safe to run concurrently (`onConflictDoNothing`). `users.role` is never read
 * as a live fallback.
 */
export async function runAuthorizationRoleMigration(): Promise<AuthorizationRoleMigrationResult> {
  const [marker] = await db.select().from(meta()).where(eq(meta().key, AUTHORIZATION_ROLE_MIGRATION_KEY)).limit(1)
  if (marker) return { skipped: true, copied: 0, unknown: [] }

  const users = schema.users as typeof schema.users & { role?: typeof schema.users.name }
  let copied = 0
  if (users.role) {
    const rows = await db.select({ id: users.id, role: users.role }).from(users).where(and(sql`${users.role} is not null`, ne(users.role, 'user')))
    const held = (role: string) => table.defaultRoles.includes(role) || table.autoRoles.includes(role)
    const values = rows
      .filter(row => typeof row.role === 'string' && row.role.trim() && !held(row.role))
      .map(row => ({ userId: Number(row.id), role: row.role!.trim(), source: 'migrated' as const, grantedBy: null }))
    for (let index = 0; index < values.length; index += INSERT_CHUNK) {
      await db.insert(userRoles()).values(values.slice(index, index + INSERT_CHUNK)).onConflictDoNothing()
    }
    copied = values.length
  }
  await db.insert(meta()).values({ key: AUTHORIZATION_ROLE_MIGRATION_KEY, value: new Date().toISOString() }).onConflictDoNothing()
  return { skipped: false, copied, unknown: await unknownAuthorizationRoles() }
}

/** Stored role names that are not configured roles (kept, ignored at runtime). */
export async function unknownAuthorizationRoles(): Promise<string[]> {
  const rows = await db.selectDistinct({ role: userRoles().role }).from(userRoles())
  return rows.map(row => row.role).filter(role => !Object.hasOwn(table.roles, role)).sort()
}

let migration: Promise<void> | undefined

/**
 * Whether `error` says the database is not there yet (no binding while prerendering or building, a connection that
 * is not set up), rather than that the migration failed.
 */
export function isAuthorizationDatabaseUnavailable(error: unknown): boolean {
  const message = error instanceof Error ? `${error.message} ${String((error as { cause?: unknown }).cause ?? '')}` : String(error)
  return /binding not found|no database|database is not (?:configured|available)/i.test(message)
}

function warnUnknownAuthorizationRoles(unknown: string[]) {
  if (!unknown.length) return
  console.warn(`[authorization] stored roles that are not configured are kept and ignored: ${unknown.join(', ')}. Add them to \`authorization.roles\` or remove them.`)
}

let warned: Promise<void> | undefined

/** Warns once per process about stored roles that are not configured. Nothing depends on it: run it in the background. */
export function checkStoredAuthorizationRoles(): Promise<void> {
  warned ??= unknownAuthorizationRoles().then(warnUnknownAuthorizationRoles, () => {
    warned = undefined
  })
  return warned
}

/**
 * Runs the `users.role` migration once per process (the marker makes later processes skip it) and warns about stored
 * roles that are not configured when it copied them. A failure is logged and retried on the next call; until then users hold only what
 * is already stored (fail closed). When the database is not available yet (`isAuthorizationDatabaseUnavailable`),
 * nothing is logged and the next call tries again.
 */
export function ensureAuthorizationRoleMigration(): Promise<void> {
  migration ??= (async () => {
    const result = await runAuthorizationRoleMigration()
    if (!result.skipped && result.copied) console.info(`[authorization] copied ${result.copied} role(s) from users.role into authorization_user_roles.`)
    // After an earlier run the check is `checkStoredAuthorizationRoles`, in the background: no request waits for it.
    if (!result.skipped) warnUnknownAuthorizationRoles(result.unknown)
  })().catch((error: unknown) => {
    migration = undefined
    if (isAuthorizationDatabaseUnavailable(error)) return
    console.error('[authorization] the users.role migration failed; it is retried on the next request', error)
  })
  return migration
}
