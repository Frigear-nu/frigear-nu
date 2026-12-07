import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { aliasedTable, and, asc, count, desc, eq, exists, gt, inArray, isNotNull, isNull, lt, max, ne, not, or, sql } from 'drizzle-orm'
import type { AnyColumn, SQL } from 'drizzle-orm'
import type { z } from 'zod'
import { apiError, chunkParams, conflict, inChunks, isUniqueViolation, likeContains, notFound, orderByQuery, pageRange, paginate, searchContains } from '@frigear-nu/module-kit/server'
import type { Page } from '@frigear-nu/module-kit/server'
import type { CrewApplyDto, CrewMemberDto, CrewStatus, MyCrewDto, Translated } from '../../../types'
import type { UsersDtoRow } from '@frigear-nu/users'
import { ladderKeys } from '@frigear-nu/teams/utils'
import { crewAccess } from '../../access'
import { canMoveCrew, newId, teamStatusOf, translate } from '../../utils'
import { toCrewMemberDto, toMyCrewDto } from './crew-dto'
import type { CrewTeamLite, CrewUserLite } from './crew-dto'
import { crewSendStatusEmail } from './crew-emails'
import type { crewMembersQuery } from './crew-schemas'
import { crewApprovedCount, crewDefaultTeamOf, crewLowestRole, crewOperationTeams, findCrewOperationTeam, findCrewSettings, getCrewOperationTeamOr400 } from './crew-settings'
import type { CrewSettingsRow, CrewTeamRow } from './crew-settings'
import { crewHashToken } from './crew-tokens'

export type CrewMemberRow = typeof schema.teamMembers.$inferSelect
export type CrewOperationRow = typeof schema.operations.$inferSelect
/** A crew membership with its team. */
export type CrewEntry = { member: CrewMemberRow, team: CrewTeamRow }
type MembersQuery = z.output<typeof crewMembersQuery>
type CrewHookName = 'crew:member:applied' | 'crew:member:approved' | 'crew:member:rejected' | 'crew:member:waitlisted' | 'crew:member:withdrawn'

const operationTeamOwned = (operationId: string): SQL =>
  and(eq(schema.teams.ownerType, 'operation'), eq(schema.teams.ownerId, operationId))!

// --- Reading ---------------------------------------------------------------------------------

/**
 * Users by id, as full rows: every column of the merged `users` table but the credentials (`usersRowColumns` of
 * `@frigear-nu/users`), so host columns reach `crew:members`. In D1-sized chunks.
 */
export async function crewUsersById(ids: number[]): Promise<Map<number, UsersDtoRow>> {
  const unique = [...new Set(ids)]
  if (!unique.length) return new Map()
  const rows = await inChunks(unique, part => db.select(usersRowColumns()).from(schema.users).where(inArray(schema.users.id, part)))
  return new Map(rows.map(row => [Number(row.id), row as unknown as UsersDtoRow]))
}

/**
 * Lets `crew:members` listeners add to `members` (badges), `users[i]` being the full user row of `members[i]` that the
 * same query loaded; once for the whole batch, and answers `members`. Every response carrying crew members passes
 * through it. Listeners never query.
 */
export async function crewExtendMembers(event: H3Event, operationId: string, members: CrewMemberDto[], users: UsersDtoRow[]): Promise<CrewMemberDto[]> {
  if (!members.length) return members
  await useNitroApp().hooks.callHook('crew:members', { event, operationId, members, users })
  return members
}

/**
 * The crew membership of a user in an operation, or `undefined`: a `team_members` row with a `crewStatus` on a team the
 * operation owns. Rows teams staff added by hand (no `crewStatus`) are not crew memberships. When a person has more than
 * one (an invite filled a row on its own team and withdrew the older one), a live row wins over a withdrawn one, then
 * the oldest.
 */
export async function findCrewEntry(userId: number, operationId: string): Promise<CrewEntry | undefined> {
  const [row] = await db.select({ member: schema.teamMembers, team: schema.teams }).from(schema.teamMembers)
    .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
    .where(and(eq(schema.teamMembers.userId, userId), operationTeamOwned(operationId), isNotNull(schema.teamMembers.crewStatus)))
    .orderBy(sql`case when ${schema.teamMembers.crewStatus} = 'withdrawn' then 1 else 0 end`, asc(schema.teamMembers.createdAt), asc(schema.teamMembers.id)).limit(1)
  return row
}

/** The crew membership with this row id, or a 404. */
export async function getCrewEntryOr404(id: string): Promise<CrewEntry> {
  const [row] = await db.select({ member: schema.teamMembers, team: schema.teams }).from(schema.teamMembers)
    .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
    .where(and(eq(schema.teamMembers.id, id), eq(schema.teams.ownerType, 'operation'), isNotNull(schema.teamMembers.crewStatus))).limit(1)
  if (!row) throw notFound('Crew member not found.')
  return row
}

/**
 * The ONE rule of who takes part in an operation, on a `team_members` row of a team it owns: a membership that grants
 * (`status` null or `active`, teams' rule) that is either a plain one (added in teams, no `crewStatus`) or an approved
 * crew row. Applied, waitlisted, rejected and withdrawn people do not take part. My crew, the apply page and the
 * `operations:participation:resolve` / `operations:participants:resolve` answers all use it, so everyone who takes part
 * (and can be given shifts) sees their crew. Mapped team roles are no rows, so a mapping rule never makes anyone take part.
 */
export const crewTakesPart = () => and(
  or(isNull(schema.teamMembers.status), eq(schema.teamMembers.status, 'active')),
  or(isNull(schema.teamMembers.crewStatus), eq(schema.teamMembers.crewStatus, 'approved')),
)

/** Whether the user holds a role on a team of the operation that crew did not create (a hand-added teams member). */
export async function crewHasPlainMembership(userId: number, operationId: string): Promise<boolean> {
  const [row] = await db.select({ id: schema.teamMembers.id }).from(schema.teamMembers)
    .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
    .where(and(eq(schema.teamMembers.userId, userId), operationTeamOwned(operationId), isNull(schema.teamMembers.crewStatus), crewTakesPart())).limit(1)
  return !!row
}

/**
 * SQL that is true when the user was approved in an operation that started before this one: "previous crew".
 * `user` is a column of the outer query (the list) or a user id.
 */
function crewPreviousExists(operation: Pick<CrewOperationRow, 'id' | 'startsAt'>, user: AnyColumn | number): SQL {
  const prev = aliasedTable(schema.teamMembers, 'prev_member')
  const prevTeam = aliasedTable(schema.teams, 'prev_team')
  return exists(db.select({ one: sql`1` }).from(prev)
    .innerJoin(prevTeam, eq(prev.teamId, prevTeam.id))
    .innerJoin(schema.operations, eq(schema.operations.id, prevTeam.ownerId))
    .where(and(
      eq(prev.userId, user),
      eq(prev.crewStatus, 'approved'),
      eq(prevTeam.ownerType, 'operation'),
      ne(schema.operations.id, operation.id),
      lt(schema.operations.startsAt, operation.startsAt),
    )))
}

/** Whether the user was approved in an earlier operation. */
export async function crewIsPreviousCrew(operation: Pick<CrewOperationRow, 'id' | 'startsAt'>, userId: number): Promise<boolean> {
  const [row] = await db.select({ found: sql<number>`case when ${crewPreviousExists(operation, userId)} then 1 else 0 end` }).from(schema.operations)
    .where(eq(schema.operations.id, operation.id)).limit(1)
  return Number(row?.found ?? 0) === 1
}

const teamLite = (team: CrewTeamRow): CrewTeamLite => ({ id: team.id, name: team.name, ownerId: team.ownerId ?? null })

/** The DTOs of crew members of one operation and their user rows (one users query), in order; no `crew:members`. */
async function crewMemberDtosAndUsers(entries: CrewEntry[], operation: Pick<CrewOperationRow, 'id' | 'startsAt'>, pii: boolean): Promise<{ members: CrewMemberDto[], users: UsersDtoRow[] }> {
  const [byId, previous] = await Promise.all([
    crewUsersById(entries.map(entry => entry.member.userId)),
    Promise.all(entries.map(entry => crewIsPreviousCrew(operation, entry.member.userId))),
  ])
  const users = entries.map(entry => byId.get(entry.member.userId) ?? { id: entry.member.userId })
  const members = entries.map((entry, i) => toCrewMemberDto({ member: entry.member, team: teamLite(entry.team), user: byId.get(entry.member.userId) as unknown as CrewUserLite, previous: previous[i]!, pii }))
  return { members, users }
}

/**
 * The DTO of one crew member; `pii` copies the email and phone number into it. For the `crew:member:*` hooks: it does
 * not go through `crew:members` (no badges); responses use `crewMemberDtos` / `crewMemberResponse`.
 */
export async function crewMemberDtoOf(entry: CrewEntry, operation: Pick<CrewOperationRow, 'id' | 'startsAt'>, pii: boolean): Promise<CrewMemberDto> {
  return (await crewMemberDtosAndUsers([entry], operation, pii)).members[0]!
}

/** The DTOs a response carries for crew members of one operation, through `crew:members` (one users query, one hook call). */
export async function crewMemberDtos(event: H3Event, entries: CrewEntry[], operation: Pick<CrewOperationRow, 'id' | 'startsAt'>, pii: boolean): Promise<CrewMemberDto[]> {
  const { members, users } = await crewMemberDtosAndUsers(entries, operation, pii)
  return crewExtendMembers(event, operation.id, members, users)
}

/** The DTO a staff response carries for a crew member: with the contact details only for a caller holding `crew:pii`. */
export async function crewMemberResponse(event: H3Event, entry: CrewEntry): Promise<CrewMemberDto> {
  const operation = await getOperationOr404(entry.team.ownerId!)
  return (await crewMemberDtos(event, [entry], operation, await allows(event, crewAccess.permissions.pii)))[0]!
}

/** The label of a role on the ladder of a team kind, as stored (a plain text or one per language); the key when unknown. */
export async function crewRoleLabelOf(event: H3Event, kind: string, role: string): Promise<Translated> {
  return (await loadTeamLadders(event))[kind]?.roles.find(item => item.key === role)?.label ?? role
}

/** The label of a role on the ladder of a team kind, in `locale`. */
export async function crewRoleLabel(event: H3Event, kind: string, role: string, locale = 'en'): Promise<string> {
  const ladder = (await loadTeamLadders(event))[kind]
  return translate(ladder?.roles.find(item => item.key === role)?.label, locale, 'en') || role
}

/** My own crew status for one entry, with the role's label. */
export async function crewMyEntryOf(event: H3Event, entry: CrewEntry, operation: Pick<CrewOperationRow, 'slug' | 'name'>): Promise<MyCrewDto> {
  return toMyCrewDto({ member: entry.member, team: teamLite(entry.team), operation, roleLabel: await crewRoleLabelOf(event, entry.team.kind, entry.member.role) })
}

/**
 * My crew status in every operation I take part in (`crewTakesPart`: an approved crew row or a membership added in
 * teams) or applied to (my own crew rows in any other status). A teams-added row shows as an approved place
 * (`source: 'teams'`), which only teams staff can end.
 */
export async function crewMyEntries(event: H3Event, userId: number): Promise<MyCrewDto[]> {
  const rows = await db.select({ member: schema.teamMembers, team: schema.teams, operation: schema.operations }).from(schema.teamMembers)
    .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
    .innerJoin(schema.operations, eq(schema.operations.id, schema.teams.ownerId))
    .where(and(eq(schema.teamMembers.userId, userId), eq(schema.teams.ownerType, 'operation'), or(isNotNull(schema.teamMembers.crewStatus), crewTakesPart())))
    .orderBy(desc(schema.operations.startsAt))
  return Promise.all(rows.map(async row => toMyCrewDto({ member: row.member, team: teamLite(row.team), operation: row.operation, roleLabel: await crewRoleLabelOf(event, row.team.kind, row.member.role) })))
}

/** A membership that makes its person take part in the team's operation: a team the operation owns, by `crewTakesPart`. */
const crewParticipating = () => and(eq(schema.teams.ownerType, 'operation'), crewTakesPart())

/** The ids of the operations a user takes part in (`operations:participation:resolve`). */
export async function crewParticipationOperationIds(userId: number): Promise<string[]> {
  const rows = await db.selectDistinct({ operationId: schema.teams.ownerId }).from(schema.teamMembers)
    .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
    .where(and(eq(schema.teamMembers.userId, userId), crewParticipating()))
  return rows.flatMap(row => row.operationId ? [row.operationId] : [])
}

/**
 * The ids (as text) of the users who take part in any of `operationIds` (`operations:participants:resolve`), in queries
 * under D1's bound parameter limit.
 */
export async function crewOperationParticipants(operationIds: string[]): Promise<string[]> {
  const ids = new Set<string>()
  for (const chunk of chunkParams([...new Set(operationIds)])) {
    const rows = await db.selectDistinct({ userId: schema.teamMembers.userId }).from(schema.teamMembers)
      .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
      .where(and(inArray(schema.teams.ownerId, chunk), crewParticipating()))
    for (const row of rows) ids.add(String(row.userId))
  }
  return [...ids]
}

/**
 * Whether a user may read an operation, by the rule of `operations:read`: a public operation, one they take part in, or
 * `operations:manage`. A private operation takes no applications from people who cannot read it.
 */
export async function crewUserReadsOperation(event: H3Event, operation: Pick<CrewOperationRow, 'id' | 'public'>, userId: number): Promise<boolean> {
  if (operation.public) return true
  return operationReadable(event, operation, { id: userId }, await userCan(event, userId, 'operations:manage'))
}

/** Whether applications to an operation are open now, by its form, status and window. */
export function crewOpenState(operation: Pick<CrewOperationRow, 'status'>, settings: CrewSettingsRow | undefined, now = new Date()): 'open' | 'scheduled' | 'closed' | 'unavailable' {
  if (!settings?.formId) return 'unavailable'
  if (operation.status === 'archived' || operation.status === 'wrapped_up') return 'closed'
  if (settings.opensAt && now.getTime() < settings.opensAt.getTime()) return 'scheduled'
  if (settings.closesAt && now.getTime() >= settings.closesAt.getTime()) return 'closed'
  return 'open'
}

/** What the apply page shows for this user: the form, or the reason why not. */
export async function crewApplyDto(operation: CrewOperationRow, settings: CrewSettingsRow | undefined, userId: number): Promise<CrewApplyDto> {
  const entry = await findCrewEntry(userId, operation.id)
  const status = (entry?.member.crewStatus ?? null) as CrewStatus | null
  let state: CrewApplyDto['state'] | undefined
  if (status === 'applied' || status === 'waitlisted' || status === 'approved') state = 'applied'
  else if (status === 'rejected') state = 'rejected'
  else if (await crewHasPlainMembership(userId, operation.id)) state = 'member'
  let formSlug: string | null = null
  if (!state) {
    state = crewOpenState(operation, settings)
    if (state === 'open') {
      const [form] = await db.select({ slug: schema.forms.slug, status: schema.forms.status }).from(schema.forms).where(eq(schema.forms.id, settings!.formId!)).limit(1)
      if (form?.status === 'published') formSlug = form.slug
      else state = 'unavailable'
    }
  }
  return {
    operationId: operation.id,
    operationSlug: operation.slug,
    operationName: operation.name,
    state,
    crewStatus: status,
    formSlug,
    opensAt: settings?.opensAt?.toISOString() ?? null,
    closesAt: settings?.closesAt?.toISOString() ?? null,
  }
}

/**
 * Keeps the phone number of an application on the user (shown with `crew:pii`), under the rule of `@frigear-nu/users`
 * (`parseUserPhone`: at most 40 digits, spaces and `+-().`). Anything else (not a string, empty, or breaking the rule)
 * is ignored and leaves the stored number as it was.
 */
export async function crewStorePhone(userId: number, value: unknown): Promise<void> {
  const phone = parseUserPhone(value)
  if (!phone) return
  await db.update(schema.users).set({ phone }).where(eq(schema.users.id, userId))
}

// --- Writing ---------------------------------------------------------------------------------

async function crewFire(event: H3Event, name: CrewHookName, operationId: string, member: CrewMemberDto): Promise<void> {
  await useNitroApp().hooks.callHook(name, { event, operationId, member })
}

/** The primary language tag of the request (`da-DK,da;q=0.9` is `da`), or `undefined`. */
export function crewRequestLocale(event: H3Event): string | undefined {
  const tag = getRequestHeader(event, 'accept-language')?.split(',')[0]?.trim().split(/[-_;]/)[0]?.toLowerCase()
  return tag && /^[a-z]{2,3}$/.test(tag) ? tag : undefined
}

const primaryLocale = (locale: string | undefined) => locale?.split(/[-_]/)[0]?.toLowerCase() || undefined

/**
 * Fires the teams member hooks for a change of a crew row, which teams' own routes would have fired. They follow the
 * grant: `added` when the row starts to hold its role (approved), `removed` when it stops, `role-changed` when an
 * approved person's role changes, and `removed` then `added` when an approved person moves to another team.
 */
async function crewFireTeamsHooks(event: H3Event, before: CrewEntry | undefined, after: CrewEntry): Promise<void> {
  const hadGrant = !!before && teamMemberStatusGrants(before.member.status)
  const hasGrant = teamMemberStatusGrants(after.member.status)
  const hooks = useNitroApp().hooks
  const ctxOf = async (entry: CrewEntry) => ({ event, team: await toAdminTeamDtoOf(event, entry.team), member: await teamMemberDtoOf(entry.member, true) })
  if (!hadGrant && hasGrant) return hooks.callHook('teams:member:added', await ctxOf(after))
  if (hadGrant && !hasGrant) return hooks.callHook('teams:member:removed', await ctxOf(before!))
  if (!hadGrant || !hasGrant) return
  if (before!.team.id !== after.team.id) {
    await hooks.callHook('teams:member:removed', await ctxOf(before!))
    return hooks.callHook('teams:member:added', await ctxOf(after))
  }
  if (before!.member.role !== after.member.role) {
    await hooks.callHook('teams:member:role-changed', { ...await ctxOf(after), from: before!.member.role, to: after.member.role })
  }
}

type CrewColumns = Partial<Pick<typeof schema.teamMembers.$inferInsert, 'crewStatus' | 'appliedAt' | 'decidedAt' | 'decidedBy' | 'submissionId' | 'waitlistPosition' | 'waitlistReason' | 'locale'>>

/**
 * Adds a crew membership in one insert, crew columns included, so a failure cannot leave a half-written row that blocks
 * the person from applying again. 409 when the person is on the team already.
 */
async function crewInsertMember(event: H3Event, input: CrewColumns & { team: CrewTeamRow, userId: number, role: string, crewStatus: CrewStatus, addedBy: number | null, fire?: boolean }): Promise<CrewEntry> {
  const { team, userId, role, addedBy, fire = true, ...columns } = input
  const taken = () => conflict('This user is a member of the team already.', { field: 'userId' })
  if (await findTeamMember(team.id, userId)) throw taken()
  const [member] = await db.insert(schema.teamMembers).values({ id: newId('tmm'), teamId: team.id, userId, role, status: teamStatusOf(input.crewStatus), addedBy, ...columns }).returning().catch((error: unknown) => {
    if (isUniqueViolation(error)) throw taken()
    throw error
  })
  forgetTeamRoles(event)
  const entry = { member: member!, team }
  if (fire) await crewFireTeamsHooks(event, undefined, entry)
  return entry
}

/**
 * Writes a crew row only if it still has the crew status the caller read (a conditional update), keeping teams' `status`
 * in step. `undefined` when somebody else changed it first. Fires nothing.
 */
async function crewWrite(event: H3Event, before: CrewEntry, patch: CrewColumns & { teamId?: string, role?: string }): Promise<CrewEntry | undefined> {
  const values: Partial<typeof schema.teamMembers.$inferInsert> = { ...patch }
  if (patch.crewStatus) values.status = teamStatusOf(patch.crewStatus as CrewStatus)
  const current = before.member.crewStatus
  const [member] = await db.update(schema.teamMembers).set(values).where(and(
    eq(schema.teamMembers.id, before.member.id),
    current === null ? isNull(schema.teamMembers.crewStatus) : eq(schema.teamMembers.crewStatus, current),
  )).returning().catch((error: unknown) => {
    // Moving to a team the person joined meanwhile (through teams or an invite): the unique (team, user) index.
    if (patch.teamId && isUniqueViolation(error)) throw conflict('This user is a member of the team already.', { field: 'teamId' })
    throw error
  })
  if (!member) return undefined
  forgetTeamRoles(event)
  const team = patch.teamId && patch.teamId !== before.team.id ? (await findTeamById(patch.teamId)) ?? before.team : before.team
  return { member, team }
}

/**
 * `crewWrite` and the teams hooks. When the row changed under the caller (`changed: false`), `entry` is its current state
 * and nothing was written or fired: the caller must not fire its own hooks or send emails either.
 */
async function crewUpdateMember(event: H3Event, before: CrewEntry, patch: CrewColumns & { teamId?: string, role?: string }): Promise<{ entry: CrewEntry, changed: boolean }> {
  const written = await crewWrite(event, before, patch)
  if (!written) return { entry: await getCrewEntryOr404(before.member.id).catch(() => before), changed: false }
  await crewFireTeamsHooks(event, before, written)
  return { entry: written, changed: true }
}

/** The next place on an operation's waiting list. Positions may repeat when requests race: the list orders by position, then by when people applied. */
async function crewNextWaitlistPosition(operationId: string): Promise<number> {
  const [row] = await db.select({ top: max(schema.teamMembers.waitlistPosition) }).from(schema.teamMembers)
    .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
    .where(and(operationTeamOwned(operationId), eq(schema.teamMembers.crewStatus, 'waitlisted')))
  return Number(row?.top ?? 0) + 1
}

/**
 * Emails the person about their new status, in their own language (`users.locale`), else the locale stored on their row
 * (the language they applied in), else English; a failing email is logged, never thrown.
 */
async function crewNotify(event: H3Event, entry: CrewEntry, operation: CrewOperationRow, settings: CrewSettingsRow | undefined, status: CrewStatus): Promise<void> {
  const member = await crewMemberDtoOf(entry, operation, true)
  const locale = (await loadUserRefs([entry.member.userId])).get(entry.member.userId)?.locale || entry.member.locale || undefined
  await crewSendStatusEmail(event, {
    userId: entry.member.userId,
    status,
    member,
    operationName: operation.name,
    roleLabel: await crewRoleLabel(event, entry.team.kind, entry.member.role, locale),
    settings,
    locale,
  })
}

/** Where a new application lands: `waitlisted` when the approved crew reached the capacity and there is a list. */
async function crewApplyStatus(operationId: string, settings: CrewSettingsRow | undefined): Promise<'applied' | 'waitlisted'> {
  if (!settings || settings.capacity === null || !settings.waitlist) return 'applied'
  return await crewApprovedCount(operationId) >= settings.capacity ? 'waitlisted' : 'applied'
}

/**
 * Registers an application: a new `applied` (or `waitlisted`, because the crew is full) person on the operation's default
 * team holding its lowest role without a grant. A person who has applied already is left as they are (`created: false`;
 * a withdrawn one reopens their application, `created: true`), and `null` is returned for someone who already works on a
 * team of the operation through teams.
 */
export async function crewApply(event: H3Event, input: { operation: CrewOperationRow, settings: CrewSettingsRow | undefined, userId: number, submissionId: string | null, locale?: string }): Promise<{ entry: CrewEntry, created: boolean } | null> {
  const { operation, settings, userId, submissionId } = input
  const locale = primaryLocale(input.locale) ?? null
  const now = new Date()
  const existing = await findCrewEntry(userId, operation.id)
  let entry: CrewEntry
  if (existing) {
    if (existing.member.crewStatus !== 'withdrawn') {
      if (submissionId && existing.member.crewStatus !== 'rejected' && submissionId !== existing.member.submissionId) {
        await db.update(schema.teamMembers).set({ submissionId }).where(eq(schema.teamMembers.id, existing.member.id))
      }
      return { entry: existing, created: false }
    }
    const status = await crewApplyStatus(operation.id, settings)
    const reopened = await crewUpdateMember(event, existing, {
      crewStatus: status,
      appliedAt: now,
      decidedAt: null,
      decidedBy: null,
      submissionId,
      locale,
      waitlistPosition: status === 'waitlisted' ? await crewNextWaitlistPosition(operation.id) : null,
      waitlistReason: status === 'waitlisted' ? 'capacity' : null,
    })
    if (!reopened.changed) return { entry: reopened.entry, created: false }
    entry = reopened.entry
  }
  else {
    if (await crewHasPlainMembership(userId, operation.id)) return null
    const team = await crewDefaultTeamOf(event, operation.id, settings)
    const status = await crewApplyStatus(operation.id, settings)
    entry = await crewInsertMember(event, {
      team,
      userId,
      role: await crewLowestRole(event, team.kind),
      crewStatus: status,
      appliedAt: now,
      submissionId,
      locale,
      waitlistPosition: status === 'waitlisted' ? await crewNextWaitlistPosition(operation.id) : null,
      waitlistReason: status === 'waitlisted' ? 'capacity' : null,
      addedBy: null,
    })
  }
  const status = entry.member.crewStatus as CrewStatus
  const dto = await crewMemberDtoOf(entry, operation, true)
  await crewFire(event, 'crew:member:applied', operation.id, dto)
  if (status === 'waitlisted') await crewFire(event, 'crew:member:waitlisted', operation.id, dto)
  await crewNotify(event, entry, operation, settings, status)
  return { entry, created: true }
}

/**
 * Moves a crew member to `approved`, `rejected` or `waitlisted`. Approving may also set the team (of the same operation)
 * and role. Asking for the status the person has is a no-op, so a double click does no harm; any other move the status
 * table does not allow is a 409. The write is conditional on the status that was read: when somebody else moved the person
 * first, the current row comes back and no hook fires and no email goes out. Fires the crew hook and sends the status email;
 * a person leaving `approved` frees a place on the waiting list. Staff approval does not check the capacity.
 */
export async function crewDecide(event: H3Event, id: string, to: 'approved' | 'rejected' | 'waitlisted' | 'withdrawn', options: { by: number | null, teamId?: string, role?: string } = { by: null }): Promise<CrewEntry> {
  const entry = await getCrewEntryOr404(id)
  const from = entry.member.crewStatus as CrewStatus
  const operationId = entry.team.ownerId!
  const operation = await getOperationOr404(operationId)
  const settings = await findCrewSettings(operationId)

  let team = entry.team
  let role = entry.member.role
  if (options.teamId && options.teamId !== team.id) {
    team = await getCrewOperationTeamOr400(operationId, options.teamId)
    if (await findTeamMember(team.id, entry.member.userId)) throw conflict('This person is on that team already.', { field: 'teamId' })
    const keys = ladderKeys((await loadTeamLadders(event))[team.kind])
    if (!keys.includes(role)) role = keys[0] ?? role
  }
  if (options.role) role = options.role
  const retargets = team.id !== entry.team.id || role !== entry.member.role
  if (retargets) await assertTeamRoleOnLadder(event, team.kind, role)

  const moves = from !== to
  if (!moves && !retargets) return entry
  if (moves && !canMoveCrew(from, to)) throw apiError(409, 'crew_invalid_transition', `A person who is ${from} cannot be ${to}.`)

  const result = await crewUpdateMember(event, entry, {
    crewStatus: to,
    decidedAt: new Date(),
    decidedBy: options.by,
    // Staff waitlisting is sticky: only people waitlisted because the crew was full are promoted automatically.
    waitlistPosition: to === 'waitlisted' ? (from === 'waitlisted' ? entry.member.waitlistPosition : await crewNextWaitlistPosition(operationId)) : null,
    waitlistReason: to === 'waitlisted' ? (from === 'waitlisted' ? entry.member.waitlistReason : 'manual') : null,
    ...(team.id !== entry.team.id ? { teamId: team.id } : {}),
    ...(role !== entry.member.role ? { role } : {}),
  })
  if (!result.changed || !moves) return result.entry
  const updated = result.entry
  await crewFire(event, `crew:member:${to}`, operationId, await crewMemberDtoOf(updated, operation, true))
  await crewNotify(event, updated, operation, settings, to)
  // The person just demoted is waitlisted by hand, so the promotion below skips them.
  if (from === 'approved') await crewPromoteWaitlist(event, operation, settings)
  return updated
}

/**
 * Adds a person to an operation's crew, approved at once: staff picked them, so there is no application to decide. A
 * person with no crew row in the operation gets one (on `teamId`, else the default team; `role`, else the lowest of the
 * ladder). A withdrawn or rejected person's row is reused (`created: false`) and approved, on the given team and role
 * when set. A person who is applied, waitlisted or approved already is a 409 with their `status` (and `memberId`), and
 * so is someone who works on a team of the operation through teams. Fires the teams hooks and `crew:member:approved`
 * and sends the approval message (`notifyUser`), like a staff approval. Staff adding does not check the capacity.
 */
export async function crewAddMember(event: H3Event, input: { operation: CrewOperationRow, userId: number, teamId?: string, role?: string, by: number | null }): Promise<{ entry: CrewEntry, created: boolean }> {
  const { operation, userId, by } = input
  const existing = await findCrewEntry(userId, operation.id)
  const status = existing?.member.crewStatus as CrewStatus | undefined
  if (existing && status && status !== 'withdrawn' && status !== 'rejected') {
    throw conflict(`This person is ${status} in this crew already.`, { field: 'userId', status, memberId: existing.member.id })
  }
  if (!existing && await crewHasPlainMembership(userId, operation.id)) {
    throw conflict('This person is on a team of this operation already.', { field: 'userId', status: null })
  }
  const settings = await findCrewSettings(operation.id)
  const team = input.teamId
    ? await getCrewOperationTeamOr400(operation.id, input.teamId)
    : existing?.team ?? await crewDefaultTeamOf(event, operation.id, settings)
  let role = input.role ?? (existing && existing.team.id === team.id ? existing.member.role : undefined)
  if (role) await assertTeamRoleOnLadder(event, team.kind, role)
  else role = await crewLowestRole(event, team.kind)

  const now = new Date()
  const decided = { crewStatus: 'approved' as const, decidedAt: now, decidedBy: by, waitlistPosition: null, waitlistReason: null }
  let entry: CrewEntry
  if (existing) {
    if (team.id !== existing.team.id && await findTeamMember(team.id, userId)) throw conflict('This person is on that team already.', { field: 'teamId' })
    const result = await crewUpdateMember(event, existing, {
      ...decided,
      ...(team.id !== existing.team.id ? { teamId: team.id } : {}),
      ...(role !== existing.member.role ? { role } : {}),
    })
    if (!result.changed) {
      const current = result.entry.member.crewStatus
      throw conflict(`This person is ${current} in this crew already.`, { field: 'userId', status: current, memberId: result.entry.member.id })
    }
    entry = result.entry
  }
  else {
    entry = await crewInsertMember(event, { team, userId, role, appliedAt: now, addedBy: by, locale: null, ...decided })
  }
  await crewFire(event, 'crew:member:approved', operation.id, await crewMemberDtoOf(entry, operation, true))
  await crewNotify(event, entry, operation, settings, 'approved')
  return { entry, created: !existing }
}

/**
 * Approves people in turn. People who cannot be approved because of what they are (unknown, another operation's, in a
 * status that cannot become approved: a 4xx) come back in `skipped`; any other failure is thrown.
 */
export async function crewApproveMany(event: H3Event, operationId: string, ids: string[], by: number | null): Promise<{ approved: CrewEntry[], skipped: string[] }> {
  const approved: CrewEntry[] = []
  const skipped: string[] = []
  for (const id of ids) {
    const entry = await getCrewEntryOr404(id).catch(() => undefined)
    if (!entry || entry.team.ownerId !== operationId || entry.member.crewStatus === 'approved') {
      skipped.push(id)
      continue
    }
    try {
      approved.push(await crewDecide(event, id, 'approved', { by }))
    }
    catch (error) {
      const status = (error as { statusCode?: number }).statusCode
      if (typeof status === 'number' && status >= 400 && status < 500) skipped.push(id)
      else throw error
    }
  }
  return { approved, skipped }
}

/** Moves a crew member to another team and/or role of the same operation (an approved person keeps their grant). */
export async function crewMove(event: H3Event, id: string, input: { teamId?: string, role?: string }): Promise<CrewEntry> {
  const entry = await getCrewEntryOr404(id)
  const operationId = entry.team.ownerId!
  let team = entry.team
  let role = entry.member.role
  if (input.teamId && input.teamId !== team.id) {
    team = await getCrewOperationTeamOr400(operationId, input.teamId)
    if (await findTeamMember(team.id, entry.member.userId)) throw conflict('This person is on that team already.', { field: 'teamId' })
    const keys = ladderKeys((await loadTeamLadders(event))[team.kind])
    if (!keys.includes(role)) role = keys[0] ?? role
  }
  if (input.role) role = input.role
  await assertTeamRoleOnLadder(event, team.kind, role)
  if (team.id === entry.team.id && role === entry.member.role) return entry
  return (await crewUpdateMember(event, entry, {
    ...(team.id !== entry.team.id ? { teamId: team.id } : {}),
    ...(role !== entry.member.role ? { role } : {}),
  })).entry
}

/**
 * Fills the places the approved crew leaves free from the waiting list (when the operation has a capacity and a list), but
 * only with people who were waitlisted because the crew was full (`waitlistReason: 'capacity'`): staff waitlisting is
 * sticky. Previous crew go first when the setting is on, then in the order people joined the list. Each candidate is
 * claimed with a conditional update and the capacity is checked again after the claim, so two requests promoting at once
 * cannot overfill the crew: the claim that went over is put back, and the loop reads the count again (both requests may
 * have put theirs back, so a place may still be free). A promotion fires the same hooks and email as an approval.
 */
export async function crewPromoteWaitlist(event: H3Event, operation: CrewOperationRow, settings: CrewSettingsRow | undefined): Promise<CrewEntry[]> {
  if (!settings || settings.capacity === null || !settings.waitlist) return []
  const promoted: CrewEntry[] = []
  for (let guard = 0; guard < 500; guard++) {
    if (await crewApprovedCount(operation.id) >= settings.capacity) break
    const previous = sql<number>`case when ${crewPreviousExists(operation, schema.teamMembers.userId)} then 1 else 0 end`
    const [next] = await db.select({ id: schema.teamMembers.id }).from(schema.teamMembers)
      .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
      .where(and(operationTeamOwned(operation.id), eq(schema.teamMembers.crewStatus, 'waitlisted'), eq(schema.teamMembers.waitlistReason, 'capacity')))
      .orderBy(...(settings.previousCrewFirst ? [desc(previous)] : []), asc(schema.teamMembers.waitlistPosition), asc(schema.teamMembers.appliedAt), asc(schema.teamMembers.id))
      .limit(1)
    if (!next) break
    const candidate = await getCrewEntryOr404(next.id).catch(() => undefined)
    if (!candidate || candidate.member.crewStatus !== 'waitlisted') continue
    const claimed = await crewWrite(event, candidate, { crewStatus: 'approved', decidedAt: new Date(), decidedBy: null, waitlistPosition: null, waitlistReason: null })
    if (!claimed) continue
    if (await crewApprovedCount(operation.id) > settings.capacity) {
      await crewWrite(event, claimed, {
        crewStatus: 'waitlisted',
        decidedAt: candidate.member.decidedAt,
        decidedBy: candidate.member.decidedBy,
        waitlistPosition: candidate.member.waitlistPosition,
        waitlistReason: 'capacity',
      })
      // Not `break`: another request may have put its own claim back at the same time, leaving a place free. The next
      // round reads the count again and stops when the crew is full.
      continue
    }
    await crewFireTeamsHooks(event, candidate, claimed)
    await crewFire(event, 'crew:member:approved', operation.id, await crewMemberDtoOf(claimed, operation, true))
    await crewNotify(event, claimed, operation, settings, 'approved')
    promoted.push(claimed)
  }
  return promoted
}

// --- Invites ---------------------------------------------------------------------------------

const gone = (code: 'invite_revoked' | 'invite_expired' | 'invite_used' | 'invite_unavailable', message: string) => apiError(410, code, message)

/** Whether an operation is over for crew: wrapped up, archived, or past its end. Invites to it no longer work. */
export function crewOperationEnded(operation: Pick<CrewOperationRow, 'status' | 'endsAt'>, now = new Date()): boolean {
  if (operation.status === 'archived' || operation.status === 'wrapped_up') return true
  return !!operation.endsAt && operation.endsAt.getTime() <= now.getTime()
}

/**
 * Accepts an invite link for a signed-in user: the invite's team, approved, with the invite's role. A use is claimed
 * atomically (`uses < maxUses`, not revoked, not expired), so a link with one use adds exactly one person even when it
 * is opened twice at once; the use is given back only when writing the membership itself fails, not when a hook listener
 * throws afterwards. 404 for an unknown token, 410 for a link that is revoked, expired or used up, or whose operation
 * has ended (wrapped up, archived or past its end: `invite_unavailable`). 409
 * `crew_already_member` when the user is approved anywhere in the operation (or holds a role there through teams), and 409
 * `crew_rejected` for a rejected applicant: staff's decision wins. An applicant who is waiting or withdrawn is moved onto
 * the team. An invite does not check the capacity.
 */
export async function crewAcceptInvite(event: H3Event, token: string, userId: number): Promise<MyCrewDto> {
  const tokenHash = await crewHashToken(token)
  const [invite] = await db.select().from(schema.crewInvites).where(eq(schema.crewInvites.tokenHash, tokenHash)).limit(1)
  if (!invite) throw notFound('This invite link is not valid.')
  const reasonOf = (row: typeof invite) => row.revokedAt
    ? gone('invite_revoked', 'This invite link was revoked.')
    : row.expiresAt && row.expiresAt.getTime() <= Date.now()
      ? gone('invite_expired', 'This invite link has expired.')
      : gone('invite_used', 'This invite link has been used up.')
  if (invite.revokedAt || (invite.expiresAt && invite.expiresAt.getTime() <= Date.now()) || invite.uses >= invite.maxUses) throw reasonOf(invite)

  const team = await findCrewOperationTeam(invite.operationId, invite.teamId)
  if (!team) throw gone('invite_unavailable', 'The team of this invite no longer exists.')
  const operation = await getOperationOr404(invite.operationId)
  if (crewOperationEnded(operation)) throw gone('invite_unavailable', 'This operation has ended, so the invite link no longer works.')
  await assertTeamRoleOnLadder(event, team.kind, invite.role)

  const existing = await findCrewEntry(userId, invite.operationId)
  const atTeam = await findTeamMember(team.id, userId)
  if (existing?.member.crewStatus === 'approved' || await crewHasPlainMembership(userId, invite.operationId)) {
    throw apiError(409, 'crew_already_member', 'You are on this crew already.')
  }
  if (existing?.member.crewStatus === 'rejected') throw apiError(409, 'crew_rejected', 'Your application was rejected, so an invite cannot add you.')

  const now = new Date()
  const claimed = await db.update(schema.crewInvites).set({ uses: sql`${schema.crewInvites.uses} + 1` }).where(and(
    eq(schema.crewInvites.id, invite.id),
    isNull(schema.crewInvites.revokedAt),
    lt(schema.crewInvites.uses, schema.crewInvites.maxUses),
    or(isNull(schema.crewInvites.expiresAt), gt(schema.crewInvites.expiresAt, now)),
  )).returning({ id: schema.crewInvites.id })
  if (!claimed.length) {
    const [fresh] = await db.select().from(schema.crewInvites).where(eq(schema.crewInvites.id, invite.id)).limit(1)
    throw fresh ? reasonOf(fresh) : notFound('This invite link is not valid.')
  }

  // The row the invite fills: the person's row on the team, else their crew row elsewhere (moved here), else a new one.
  const base: CrewEntry | undefined = atTeam ? { member: atTeam, team } : existing
  const decided = { crewStatus: 'approved' as const, decidedAt: now, decidedBy: invite.createdBy ?? null, waitlistPosition: null, waitlistReason: null }
  let entry: CrewEntry
  try {
    if (base) {
      const result = await crewWrite(event, base, {
        ...decided,
        role: invite.role,
        ...(base.team.id !== team.id ? { teamId: team.id } : {}),
        ...(base.member.crewStatus ? {} : { appliedAt: now }),
        ...(base.member.locale ? {} : { locale: crewRequestLocale(event) ?? null }),
      })
      if (!result) throw apiError(409, 'conflict', 'Your crew status changed meanwhile. Try the link again.')
      entry = result
      // A second crew row of the same person elsewhere in the operation would double count them: it is withdrawn.
      if (existing && existing.member.id !== base.member.id) {
        await crewWrite(event, existing, { crewStatus: 'withdrawn', decidedAt: now, decidedBy: null, waitlistPosition: null, waitlistReason: null })
      }
    }
    else {
      // The teams hooks run below, after the membership is safely written.
      entry = await crewInsertMember(event, { team, userId, role: invite.role, appliedAt: now, addedBy: invite.createdBy ?? null, locale: crewRequestLocale(event) ?? null, fire: false, ...decided })
    }
  }
  catch (error) {
    // The use was not spent on anybody: give it back. (Hook listeners run after this block and never give it back.)
    await db.update(schema.crewInvites).set({ uses: sql`${schema.crewInvites.uses} - 1` }).where(eq(schema.crewInvites.id, invite.id))
    throw error
  }

  const settings = await findCrewSettings(operation.id)
  await crewFireTeamsHooks(event, base, entry)
  await crewFire(event, 'crew:member:approved', operation.id, await crewMemberDtoOf(entry, operation, true))
  await crewNotify(event, entry, operation, settings, 'approved')
  return toMyCrewDto({ member: entry.member, team: teamLite(entry.team), operation, roleLabel: await crewRoleLabelOf(event, entry.team.kind, entry.member.role) })
}

// --- Staff list ------------------------------------------------------------------------------

/** The ids of the teams of an operation that a user leads (the ladder's lead role and up). */
export async function crewLedTeamIds(event: H3Event, userId: number, operationId: string): Promise<string[]> {
  const led: string[] = []
  for (const team of await crewOperationTeams(operationId)) {
    if (await isTeamLead(event, userId, team.id)) led.push(team.id)
  }
  return led
}

/**
 * One page of an operation's crew. `teamIds` limits it to those teams (what a lead may read; `[]` is nobody) and `pii`
 * copies emails and phone numbers into the rows and lets the search match them. The rows and their full user rows come
 * from one query, which `crew:members` maps into the page.
 */
export async function crewMembersPage(event: H3Event, operation: CrewOperationRow, query: MembersQuery, scope: { teamIds?: string[], pii: boolean }): Promise<Page<CrewMemberDto>> {
  if (scope.teamIds && !scope.teamIds.length) return paginate({ items: [], total: 0, query })
  const previous = crewPreviousExists(operation, schema.teamMembers.userId)
  const search = query.q
    ? or(searchContains(schema.users.searchText, query.q), scope.pii ? likeContains(schema.users.email, query.q) : undefined)
    : undefined
  const where = and(
    operationTeamOwned(operation.id),
    isNotNull(schema.teamMembers.crewStatus),
    query.status ? eq(schema.teamMembers.crewStatus, query.status) : undefined,
    query.team ? eq(schema.teamMembers.teamId, query.team) : undefined,
    query.previous === 'true' ? previous : query.previous === 'false' ? not(previous) : undefined,
    scope.teamIds ? inArray(schema.teamMembers.teamId, scope.teamIds) : undefined,
    search,
  )
  const previousFlag = sql<number>`case when ${previous} then 1 else 0 end`
  const [rows, [totals]] = await Promise.all([
    db.select({
      member: schema.teamMembers,
      team: { id: schema.teams.id, name: schema.teams.name, ownerId: schema.teams.ownerId },
      // Every users column but the credentials, host columns included: `crew:members` maps them without a query.
      user: usersRowColumns(),
      previous: previousFlag,
    }).from(schema.teamMembers)
      .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
      .leftJoin(schema.users, eq(schema.users.id, schema.teamMembers.userId))
      .where(where)
      .orderBy(...orderByQuery({
        appliedAt: schema.teamMembers.appliedAt,
        name: schema.users.name,
        crewStatus: schema.teamMembers.crewStatus,
        role: schema.teamMembers.role,
        previousCrew: previousFlag,
        waitlistPosition: schema.teamMembers.waitlistPosition,
      }, query, { tiebreaker: schema.teamMembers.id }))
      .limit(pageRange(query).limit).offset(pageRange(query).offset),
    db.select({ total: count() }).from(schema.teamMembers)
      .innerJoin(schema.teams, eq(schema.teamMembers.teamId, schema.teams.id))
      .leftJoin(schema.users, eq(schema.users.id, schema.teamMembers.userId))
      .where(where),
  ])
  const members = rows.map(row => toCrewMemberDto({ member: row.member, team: row.team, user: row.user, previous: Number(row.previous) === 1, pii: scope.pii }))
  // A membership without a user row (left join) still gets a row with its id.
  const users = rows.map(row => (row.user ?? { id: row.member.userId }) as UsersDtoRow)
  return paginate({
    items: await crewExtendMembers(event, operation.id, members, users),
    total: Number(totals?.total ?? 0),
    query,
  })
}
