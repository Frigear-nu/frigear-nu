import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { apiClient, expectApiError, fixtureSqlite, reindexOf, runSearchReindex } from '@frigear-nu/module-kit/testing'
import type { ApiMethod } from '@frigear-nu/module-kit/testing'
import { authApi } from '@frigear-nu/auth/api'
import { teamsApi } from '../src/runtime/utils/api'
import { teamsAccess } from '../src/runtime/access'
import { getHooksFor, getOwner, givePlan, registerUser } from './helpers'

type Session = Awaited<ReturnType<typeof registerUser>>
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely typed JSON responses
type Json = Record<string, any>

const json = (cookie: string | undefined, method: ApiMethod, path: string, body?: unknown) => apiClient({ cookie }).fetch(method, path, body)
const ok = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBeLessThan(300)
  return response.status === 204 ? {} as Json : response.json() as Promise<Json>
}

let counter = 0

async function createToken(cookie: string, scopes: string[]) {
  return (await ok(await json(cookie, 'POST', authApi.me.tokens, { name: 'test', scopes }))).token as string
}

describe('teams (authenticated, database-backed)', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/authenticated', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/authenticated/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({ rootDir, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

  let staff: Session
  const user = (name: string, domain = 'example.com') => registerUser(name, `${name.toLowerCase()}${++counter}@${domain}`)

  beforeAll(async () => {
    staff = await registerUser('Staff', 'staff@staff.test')
  })

  const createTeam = async (overrides: Json = {}): Promise<Json> => ok(await json(staff.cookie, 'POST', teamsApi.admin.teams, {
    ownerType: 'operation',
    ownerId: 'opr_summer',
    kind: 'bar',
    name: { en: `Bar ${++counter}`, da: `Bar ${counter}` },
    ...overrides,
  }))
  const createRule = async (body: Json): Promise<Json> => ok(await json(staff.cookie, 'POST', teamsApi.admin.mappings, { ownerType: 'operation', ownerId: 'opr_summer', ...body }))
  const addMember = (teamId: string, userId: number, role: string) => json(staff.cookie, 'POST', teamsApi.admin.members(teamId), { userId, role })
  const myTeams = async (cookie: string) => ok(await json(cookie, 'GET', teamsApi.me.teams)) as unknown as Promise<Json[]>

  describe('ladders', () => {
    it('stores the option\'s ladders and the shipped default one on the first request', async () => {
      const rows = await $fetch<Json[]>('/api/test/ladders')
      const bar = rows.find(row => row.kind === 'bar')
      expect(bar?.roles.map((role: Json) => role.key)).toEqual(['volunteer', 'bartender', 'lead', 'coordinator'])
      expect(bar?.leadFrom).toBe('lead')
      expect(rows.find(row => row.kind === 'default')?.roles.map((role: Json) => role.key)).toEqual(['member', 'lead'])
      expect(rows.find(row => row.kind === 'firstaid')?.roles.map((role: Json) => role.key)).toEqual(['helper', 'medic'])
      const listed = await ok(await json(staff.cookie, 'GET', teamsApi.admin.ladders)) as unknown as Json[]
      expect(listed.find(ladder => ladder.kind === 'bar')).toMatchObject({ source: 'stored', leadFrom: 'lead' })
    })

    it('edits a ladder, and refuses to remove a role still in use (409 team_role_in_use)', async () => {
      const team = await createTeam({ kind: 'firstaid' })
      const someone = await user('Medic')
      await ok(await addMember(team.id, someone.id, 'medic'))
      const withoutMedic = { roles: [{ key: 'helper', label: 'Helper' }], leadFrom: null }
      await expectApiError(json(staff.cookie, 'PUT', teamsApi.admin.ladder('firstaid'), withoutMedic), 409, 'team_role_in_use')
      const saved = await ok(await json(staff.cookie, 'PUT', teamsApi.admin.ladder('firstaid'), {
        roles: [{ key: 'helper', label: 'Helper' }, { key: 'medic', label: 'Medic' }, { key: 'lead-medic', label: 'Lead medic' }],
        leadFrom: 'lead-medic',
      }))
      expect(saved).toMatchObject({ kind: 'firstaid', leadFrom: 'lead-medic', source: 'stored' })
      expect((await json(staff.cookie, 'PUT', teamsApi.admin.ladder('firstaid'), { roles: [{ key: 'Bad Key', label: 'x' }] })).status).toBe(400)

      // A rule for every team of an owner that has a firstaid team keeps its role on the ladder too.
      await createRule({ match: { role: 'supervisor' }, teamRole: 'lead-medic' })
      const withoutLead = { roles: [{ key: 'helper', label: 'Helper' }, { key: 'medic', label: 'Medic' }], leadFrom: 'medic' }
      const refused = await json(staff.cookie, 'PUT', teamsApi.admin.ladder('firstaid'), withoutLead)
      expect(refused.status).toBe(409)
      expect((await refused.json() as Json).data).toMatchObject({ code: 'team_role_in_use', roles: ['lead-medic'] })
      expect((await json(staff.cookie, 'PUT', teamsApi.admin.ladder('firstaid'), { roles: [{ key: 'a', label: 'A' }], leadFrom: 'b' })).status).toBe(400)
    })
  })

  describe('access', () => {
    it('denies the admin API by default: anonymous 401, non-staff 403', async () => {
      const nobody = await user('Nobody')
      expect((await json(undefined, 'GET', teamsApi.admin.teams)).status).toBe(401)
      expect((await json(undefined, 'GET', teamsApi.admin.team('tem_missing'))).status).toBe(401)
      expect((await json(undefined, 'DELETE', teamsApi.admin.member('tem_missing', 1))).status).toBe(401)
      expect((await json(undefined, 'GET', teamsApi.me.teams)).status).toBe(401)
      await expectApiError(json(nobody.cookie, 'GET', teamsApi.admin.teams), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'GET', teamsApi.admin.team('tem_missing')), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'POST', teamsApi.admin.mappings, {}), 403, 'forbidden')
    })

    it('reads /me with a teams:read token or the teams scope, and refuses a token without (insufficient_scope)', async () => {
      const someone = await user('Scoped')
      const team = await createTeam()
      await ok(await addMember(team.id, someone.id, 'bartender'))
      for (const scope of [teamsAccess.permissions.read, 'teams']) {
        const client = apiClient({ bearer: await createToken(someone.cookie, [scope]) })
        const grants = await client.json<Json[]>('GET', teamsApi.me.teams)
        expect(grants.find(grant => grant.teamId === team.id)).toMatchObject({ role: 'bartender', source: 'explicit' })
      }
      const other = apiClient({ bearer: await createToken(someone.cookie, [teamsAccess.permissions.lead]) })
      await expectApiError(other.json('GET', teamsApi.me.teams), 403, 'insufficient_scope')
      await expectApiError(other.json('GET', teamsApi.members(team.id)), 403, 'insufficient_scope')
    })

    it('refuses a staff token without teams:manage on the admin API (insufficient_scope)', async () => {
      const readOnly = apiClient({ bearer: await createToken(staff.cookie, [teamsAccess.permissions.read]) })
      await expectApiError(readOnly.json('GET', teamsApi.admin.teams), 403, 'insufficient_scope')
      const manage = apiClient({ bearer: await createToken(staff.cookie, [teamsAccess.permissions.manage]) })
      expect((await manage.json<Json>('GET', teamsApi.admin.teams)).items).toBeDefined()
    })

    it('lets teams:* manage teams but never reach teams:pii (no emails)', async () => {
      const wild = await registerUser('Wild', `wild${++counter}@wild.test`)
      const team = await createTeam()
      const someone = await user('Hidden')
      await ok(await addMember(team.id, someone.id, 'volunteer'))
      const members = await ok(await json(wild.cookie, 'GET', teamsApi.members(team.id))) as unknown as Json[]
      expect(members.map(member => member.userId)).toContain(someone.id)
      expect(members.every(member => !('email' in member))).toBe(true)

      const wildToken = apiClient({ bearer: await createToken(staff.cookie, ['teams:*']) })
      const viaToken = await wildToken.json<Json[]>('GET', teamsApi.members(team.id))
      expect(viaToken.every(member => !('email' in member))).toBe(true)
      const users = await wildToken.json<Json[]>('GET', `${teamsApi.admin.users}?q=hidden`)
      expect(users.length).toBeGreaterThan(0)
      expect(users.every(found => !('email' in found))).toBe(true)
      // Without teams:pii the lookup never matches on the email, so it cannot probe addresses.
      const domain = 'example.com'
      expect(await wildToken.json<Json[]>('GET', `${teamsApi.admin.users}?q=${domain}`)).toEqual([])
      const asStaff = await ok(await json(staff.cookie, 'GET', `${teamsApi.admin.users}?q=${domain}`)) as unknown as Json[]
      expect(asStaff.length).toBeGreaterThan(0)
    })

    it('shows emails with teams:pii only, and a team only to its members and staff', async () => {
      const team = await createTeam()
      const member = await user('Insider')
      const outsider = await user('Outsider')
      await ok(await addMember(team.id, member.id, 'volunteer'))

      const asStaff = await ok(await json(staff.cookie, 'GET', teamsApi.members(team.id))) as unknown as Json[]
      expect(asStaff.find(item => item.userId === member.id)?.email).toMatch(/@example\.com$/)
      const asMember = await ok(await json(member.cookie, 'GET', teamsApi.members(team.id))) as unknown as Json[]
      expect(asMember.find(item => item.userId === member.id)).toMatchObject({ name: 'Insider', role: 'volunteer', source: 'explicit' })
      expect(asMember.every(item => !('email' in item))).toBe(true)

      // The membership status is for staff and leads only.
      expect(asStaff.find(item => item.userId === member.id)).toHaveProperty('status', null)
      expect(asMember.every(item => !('status' in item))).toBe(true)
      // Mapped members are listed for staff and leads only.
      await expectApiError(json(member.cookie, 'GET', `${teamsApi.members(team.id)}?include=mapped`), 403, 'forbidden')
      expect(await ok(await json(member.cookie, 'GET', teamsApi.team(team.id)))).toMatchObject({ id: team.id, kind: 'bar' })
      await expectApiError(json(outsider.cookie, 'GET', teamsApi.team(team.id)), 403, 'forbidden')
      await expectApiError(json(outsider.cookie, 'GET', teamsApi.members(team.id)), 403, 'forbidden')
      // 401 before 404.
      expect((await json(undefined, 'GET', teamsApi.team('tem_missing'))).status).toBe(401)
      await expectApiError(json(staff.cookie, 'GET', teamsApi.team('tem_missing')), 404, 'not_found')
    })
  })

  describe('teams and owners', () => {
    it('creates a platform team with a null owner id, and an operation team for a known operation', async () => {
      const platform = await createTeam({ ownerType: 'platform', ownerId: null, kind: 'firstaid', name: 'First aid' })
      expect(platform).toMatchObject({ ownerType: 'platform', ownerId: null, ownerLabel: null, memberCount: 0 })
      expect(platform.id).toMatch(/^tem_/)
      const bar = await createTeam({ capacity: 12, description: { en: 'Main bar' } })
      expect(bar).toMatchObject({ ownerType: 'operation', ownerId: 'opr_summer', ownerLabel: 'Summer Festival 2030', capacity: 12 })

      const listed = await ok(await json(staff.cookie, 'GET', `${teamsApi.admin.teams}?ownerType=platform&pageSize=100`))
      expect(listed.items.map((item: Json) => item.id)).toContain(platform.id)
      expect(listed.items.map((item: Json) => item.id)).not.toContain(bar.id)
      const byOwner = await ok(await json(staff.cookie, 'GET', `${teamsApi.admin.teams}?ownerType=operation&ownerId=opr_summer&pageSize=100`))
      expect(byOwner.items.map((item: Json) => item.id)).toContain(bar.id)

      const patched = await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.team(bar.id), { name: 'Renamed bar', capacity: null }))
      expect(patched).toMatchObject({ name: 'Renamed bar', capacity: null, kind: 'bar' })
    })

    it('searches names with capital Ø, Æ and Å in any language and case (teams.searchText)', async () => {
      const marker = `dk${++counter}`
      const team = await createTeam({ name: { da: `ØLTELT ÆBLE ${marker}`, en: `Beer tent ${marker}` } })
      const found = async (q: string) => ((await ok(await json(staff.cookie, 'GET', `${teamsApi.admin.teams}?q=${encodeURIComponent(q)}&pageSize=100`))).items as Json[]).map(item => item.id)
      for (const q of [`øltelt æble ${marker}`, `Øltelt ÆBLE ${marker}`, `BEER TENT ${marker}`]) expect(await found(q), q).toEqual([team.id])
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.team(team.id), { name: `Årets bar ${marker}` }))
      expect(await found(`ÅRETS BAR ${marker}`)).toEqual([team.id])
      expect(await found(`øltelt æble ${marker}`)).toEqual([])
    })

    it('finds owners for the owner picker by name (teams:owner:search) and labels one by id (teams:owner:resolve)', async () => {
      const marker = `own${++counter}`
      const team = await createTeam({ name: { da: `ØLBAR ${marker}`, en: `Beer bar ${marker}` } })
      const owners = async (query: string) => ok(await json(staff.cookie, 'GET', `${teamsApi.admin.owners}?${query}`))

      for (const q of [`ølbar ${marker}`, `BEER BAR ${marker}`]) {
        expect(await owners(`type=team&q=${encodeURIComponent(q)}`), q).toEqual({ items: [{ id: team.id, label: team.name }], searchable: true })
      }
      expect(await owners(`type=team&q=${marker}zzz`)).toEqual({ items: [], searchable: true })
      // No term lists the first owners, at most 20.
      const first = await owners('type=team')
      expect(first.searchable).toBe(true)
      expect(first.items.length).toBeGreaterThan(0)
      expect(first.items.length).toBeLessThanOrEqual(20)

      // `id`: that one owner's label, for an edit form; an unknown id gives no items.
      expect(await owners(`type=team&id=${team.id}`)).toEqual({ items: [{ id: team.id, label: team.name }], searchable: true })
      expect(await owners('type=team&id=tem_missing')).toEqual({ items: [], searchable: true })
      expect(await owners('type=operation&id=opr_summer')).toEqual({ items: [{ id: 'opr_summer', label: 'Summer Festival 2030' }], searchable: true })
      // Nobody searches operations here (operations is not installed), nor an unknown type: the picker takes a typed id.
      expect(await owners('type=operation&q=summer')).toEqual({ items: [], searchable: false })
      expect(await owners('type=planet&q=x')).toEqual({ items: [], searchable: false })
      expect((await json(staff.cookie, 'GET', `${teamsApi.admin.owners}?type=Not%20A%20Type`)).status).toBe(400)
    })

    it('keeps the owner picker to staff: anonymous 401, non-staff 403, a token without teams:manage insufficient_scope', async () => {
      const nobody = await user('NoOwners')
      expect((await json(undefined, 'GET', `${teamsApi.admin.owners}?type=team`)).status).toBe(401)
      await expectApiError(json(nobody.cookie, 'GET', `${teamsApi.admin.owners}?type=team`), 403, 'forbidden')
      const readOnly = apiClient({ bearer: await createToken(staff.cookie, [teamsAccess.permissions.read]) })
      await expectApiError(readOnly.json('GET', `${teamsApi.admin.owners}?type=team`), 403, 'insufficient_scope')
      const manage = apiClient({ bearer: await createToken(staff.cookie, [teamsAccess.permissions.manage]) })
      expect((await manage.json<Json>('GET', `${teamsApi.admin.owners}?type=team`)).searchable).toBe(true)
    })

    it('search:reindex refolds teams.searchText left by the ASCII-only SQL backfill, and a second run changes nothing', async () => {
      const marker = `rx${++counter}`
      const team = await createTeam({ name: { da: `ØLTELT ÆBLE ÅS ${marker}`, en: `Beer tent ${marker}` } })
      const found = async (q: string) => ((await ok(await json(staff.cookie, 'GET', `${teamsApi.admin.teams}?q=${encodeURIComponent(q)}&pageSize=100`))).items as Json[]).map(item => item.id)
      const sqlite = fixtureSqlite(`${dataDir}/db/sqlite.db`)
      // The backfill of the migration that added the column: sqlite's lower() keeps Æ, Ø and Å.
      sqlite.exec('update teams set searchText = lower(coalesce((select group_concat(value, char(10)) from json_each(teams.name)), \'\')) where id = ?', team.id)
      expect(await found(`øltelt æble ${marker}`)).toEqual([])

      const first = reindexOf(await runSearchReindex(), 'teams')!
      expect(first.updated).toBeGreaterThanOrEqual(1)
      expect(sqlite.query<{ searchText: string }>('select searchText from teams where id = ?', team.id)[0]!.searchText)
        .toBe(`øltelt æble ås ${marker}\nbeer tent ${marker}`)
      expect(await found(`øltelt æble ås ${marker}`)).toEqual([team.id])

      expect(reindexOf(await runSearchReindex(), 'teams')).toEqual({ ...first, updated: 0 })
    })

    it('validates the owner, the kind and the parent (400)', async () => {
      const base = { kind: 'bar', name: 'Nope' }
      for (const body of [
        { ...base, ownerType: 'operation', ownerId: 'opr_unknown' },
        { ...base, ownerType: 'operation', ownerId: null },
        { ...base, ownerType: 'galaxy', ownerId: 'x' },
        { ...base, ownerType: 'platform', ownerId: 'something' },
        { ...base, ownerType: 'platform', ownerId: null, kind: 'unknown-kind' },
        { ...base, ownerType: 'platform', ownerId: null, parentId: 'tem_missing' },
        { ownerType: 'platform', kind: 'bar' },
      ]) {
        expect((await json(staff.cookie, 'POST', teamsApi.admin.teams, body)).status, JSON.stringify(body)).toBe(400)
      }
    })

    it('answers teams:owner:resolve for teams', async () => {
      const team = await createTeam({ name: { en: 'Owner bar', da: 'Ejerbar' } })
      expect(await getOwner('team', team.id)).toEqual({ label: { en: 'Owner bar', da: 'Ejerbar' }, exists: true })
      expect(await getOwner('team', 'tem_missing')).toEqual({ label: null, exists: false })
    })

    it('deletes a team with its members, its own rules and its links to other teams (foreign key cascades)', async () => {
      const team = await createTeam()
      const someone = await user('Gone')
      await ok(await addMember(team.id, someone.id, 'volunteer'))
      await createRule({ teamId: team.id, match: { role: 'supervisor' }, teamRole: 'bartender' })
      // Linked both ways: working on a project, and worked on by another team.
      const project = await createTeam({ kind: 'project' })
      const helper = await createTeam()
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.contributions(project.id), { teamId: team.id }))
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.contributions(team.id), { teamId: helper.id }))
      const rows = () => $fetch<Json>('/api/test/member-rows', { query: { teamId: team.id } })
      expect(await rows()).toEqual({ members: 1, rules: 1, contributions: 2 })
      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.team(team.id))).status).toBe(204)
      expect(await rows()).toEqual({ members: 0, rules: 0, contributions: 0 })
      // Both other teams stay, without the link.
      expect((await ok(await json(staff.cookie, 'GET', teamsApi.admin.contributions(project.id)))).contributors).toEqual([])
      expect((await ok(await json(staff.cookie, 'GET', teamsApi.admin.contributions(helper.id)))).workingOn).toEqual([])
      await expectApiError(json(staff.cookie, 'GET', teamsApi.admin.team(team.id)), 404, 'not_found')
      expect((await myTeams(someone.cookie)).find(grant => grant.teamId === team.id)).toBeUndefined()
    })
  })

  describe('members', () => {
    it('adds, changes and removes a member, firing the hooks', async () => {
      const team = await createTeam()
      const someone = await user('Hooked')
      const added = await ok(await addMember(team.id, someone.id, 'volunteer'))
      expect(added).toMatchObject({ userId: someone.id, role: 'volunteer', source: 'explicit', name: 'Hooked' })
      expect(added.id).toMatch(/^tmm_/)
      expect(added.email).toMatch(/@example\.com$/)

      await expectApiError(addMember(team.id, someone.id, 'bartender'), 409, 'conflict')
      expect(await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, someone.id), { role: 'bartender' }))).toMatchObject({ role: 'bartender' })
      // A status change alone fires no role hook.
      expect(await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, someone.id), { status: 'approved' }))).toMatchObject({ status: 'approved' })
      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.member(team.id, someone.id))).status).toBe(204)
      await expectApiError(json(staff.cookie, 'DELETE', teamsApi.admin.member(team.id, someone.id)), 404, 'not_found')

      expect((await getHooksFor(team.id)).map(hook => [hook.name, hook.role, hook.from, hook.to])).toEqual([
        ['added', 'volunteer', undefined, undefined],
        ['role-changed', 'bartender', 'volunteer', 'bartender'],
        ['removed', 'bartender', undefined, undefined],
      ])
    })

    it('refuses a role that is not on the team kind\'s ladder, and an unknown user (400)', async () => {
      const team = await createTeam()
      const someone = await user('Laddered')
      expect((await addMember(team.id, someone.id, 'medic')).status).toBe(400)
      expect((await addMember(team.id, 999_999, 'volunteer')).status).toBe(400)
      await ok(await addMember(team.id, someone.id, 'volunteer'))
      expect((await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, someone.id), { role: 'medic' })).status).toBe(400)
    })
  })

  describe('role mapping', () => {
    it('shows a global supervisor as a lead in every bar team of the operation, mapped, and lets an explicit assignment override it', async () => {
      const team = await createTeam()
      const other = await createTeam()
      const rule = await createRule({ match: { role: 'supervisor' }, teamRole: 'lead' })
      expect(rule).toMatchObject({ teamId: null, match: { role: 'supervisor' }, teamRole: 'lead', priority: 0 })

      const manager = await user('Manager', 'bar.test')
      const grants = await myTeams(manager.cookie)
      expect(grants.find(grant => grant.teamId === team.id)).toMatchObject({ ownerType: 'operation', ownerId: 'opr_summer', kind: 'bar', role: 'lead', source: 'mapped' })
      expect(grants.find(grant => grant.teamId === other.id)).toMatchObject({ role: 'lead', source: 'mapped' })
      // A plain member holds no mapped role from this rule.
      const member = await user('Plain', 'member.test')
      expect((await myTeams(member.cookie)).filter(grant => grant.teamId === team.id)).toEqual([])

      // Mapped members are listed on demand.
      const plain = await ok(await json(staff.cookie, 'GET', teamsApi.members(team.id))) as unknown as Json[]
      expect(plain.find(item => item.userId === manager.id)).toBeUndefined()
      const withMapped = await ok(await json(staff.cookie, 'GET', `${teamsApi.members(team.id)}?include=mapped`)) as unknown as Json[]
      expect(withMapped.find(item => item.userId === manager.id)).toMatchObject({ id: null, role: 'lead', source: 'mapped', status: null })

      await ok(await addMember(team.id, manager.id, 'bartender'))
      const after = await myTeams(manager.cookie)
      expect(after.filter(grant => grant.teamId === team.id)).toEqual([expect.objectContaining({ role: 'bartender', source: 'explicit' })])
      // The ladder's label of the role comes along, for the dashboard item.
      expect(after.find(grant => grant.teamId === team.id)).toMatchObject({ roleLabel: 'Bartender' })
      expect(after.find(grant => grant.teamId === other.id)).toMatchObject({ roleLabel: 'Lead' })
      expect(after.find(grant => grant.teamId === other.id)).toMatchObject({ role: 'lead', source: 'mapped' })
      // Explicit grants come first.
      expect(after[0]).toMatchObject({ source: 'explicit' })

      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.mapping(rule.id))).status).toBe(204)
      expect((await myTeams(manager.cookie)).find(grant => grant.teamId === other.id)).toBeUndefined()
    })

    it('picks between matching rules by priority, then by the higher role', async () => {
      const owner = { ownerType: 'operation', ownerId: 'opr_priority' }
      const team = await createTeam(owner)
      // `supervisor` inherits `member`, so both rules match a supervisor.
      await createRule({ ...owner, match: { role: 'supervisor' }, teamRole: 'lead' })
      const volunteerRule = await createRule({ ...owner, match: { role: 'member' }, teamRole: 'volunteer' })
      const manager = await user('Ranked', 'bar.test')
      expect((await myTeams(manager.cookie)).find(grant => grant.teamId === team.id)).toMatchObject({ role: 'lead' })

      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.mapping(volunteerRule.id), { priority: 10 }))
      expect((await myTeams(manager.cookie)).find(grant => grant.teamId === team.id)).toMatchObject({ role: 'volunteer', source: 'mapped' })

      const member = await user('Member', 'member.test')
      expect((await myTeams(member.cookie)).find(grant => grant.teamId === team.id)).toMatchObject({ role: 'volunteer', source: 'mapped' })
    })

    it('maps a plan through teams:roles:resolve, on a platform team', async () => {
      const team = await createTeam({ ownerType: 'platform', ownerId: null, name: 'Plan bar' })
      await createRule({ ownerType: 'platform', ownerId: null, teamId: team.id, match: { plan: 'yearly' }, teamRole: 'volunteer' })
      const subscriber = await user('Subscriber')
      expect((await myTeams(subscriber.cookie)).find(grant => grant.teamId === team.id)).toBeUndefined()
      await givePlan(subscriber.cookie, 'yearly')
      expect((await myTeams(subscriber.cookie)).find(grant => grant.teamId === team.id)).toMatchObject({ ownerType: 'platform', ownerId: null, role: 'volunteer', source: 'mapped' })
    })

    it('lists mapped members from the role holders (inheritance included) and the candidates listeners', async () => {
      const team = await createTeam({ ownerType: 'platform', ownerId: null, name: 'Candidates bar' })
      await createRule({ ownerType: 'platform', ownerId: null, teamId: team.id, match: { role: 'member' }, teamRole: 'volunteer' })
      await createRule({ ownerType: 'platform', ownerId: null, teamId: team.id, match: { plan: 'monthly' }, teamRole: 'bartender' })
      // `supervisor` inherits `member`: auth's `listRoleHolders` lists both, through the role provider's `holders`.
      const supervisor = await user('Candidatesup', 'bar.test')
      const member = await user('Candidatemember', 'member.test')
      const outsider = await user('Candidateoutsider')
      const subscriber = await user('Candidatesub')
      await givePlan(subscriber.cookie, 'monthly')
      const listed = await ok(await json(staff.cookie, 'GET', `${teamsApi.members(team.id)}?include=mapped`)) as unknown as Json[]
      expect(listed.find(item => item.userId === supervisor.id)).toMatchObject({ role: 'volunteer', source: 'mapped' })
      expect(listed.find(item => item.userId === member.id)).toMatchObject({ role: 'volunteer', source: 'mapped' })
      expect(listed.find(item => item.userId === subscriber.id)).toMatchObject({ role: 'bartender', source: 'mapped' })
      expect(listed.find(item => item.userId === outsider.id)).toBeUndefined()
    })

    it('leaves the holders of an except role out of a rule, in the grants and the mapped members', async () => {
      const team = await createTeam({ ownerType: 'platform', ownerId: null, name: 'Except bar' })
      // `supervisor` inherits `member`; the rule leaves supervisors out.
      const rule = await createRule({ ownerType: 'platform', ownerId: null, teamId: team.id, match: { role: 'member', except: ['supervisor', 'supervisor'] }, teamRole: 'volunteer' })
      expect(rule.match).toEqual({ role: 'member', except: ['supervisor'] })
      const supervisor = await user('Exceptsup', 'bar.test')
      const member = await user('Exceptmember', 'member.test')
      expect((await myTeams(supervisor.cookie)).find(grant => grant.teamId === team.id)).toBeUndefined()
      expect((await myTeams(member.cookie)).find(grant => grant.teamId === team.id)).toMatchObject({ role: 'volunteer', source: 'mapped' })
      const listed = await ok(await json(staff.cookie, 'GET', `${teamsApi.members(team.id)}?include=mapped`)) as unknown as Json[]
      expect(listed.find(item => item.userId === supervisor.id)).toBeUndefined()
      expect(listed.find(item => item.userId === member.id)).toMatchObject({ role: 'volunteer', source: 'mapped' })

      // A rule cannot leave out its own role; an empty except list is not stored.
      expect((await json(staff.cookie, 'PATCH', teamsApi.admin.mapping(rule.id as string), { match: { role: 'member', except: ['member'] } })).status).toBe(400)
      const cleared = await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.mapping(rule.id as string), { match: { role: 'member', except: [] } }))
      expect(cleared.match).toEqual({ role: 'member' })
    })

    it('resolves mapped candidates in bulk: the statement count does not grow with the candidates', async () => {
      const team = await createTeam({ ownerType: 'platform', ownerId: null, name: 'Bulk bar' })
      await createRule({ ownerType: 'platform', ownerId: null, teamId: team.id, match: { role: 'member' }, teamRole: 'volunteer' })
      await createRule({ ownerType: 'platform', ownerId: null, teamId: team.id, match: { plan: 'weekly' }, teamRole: 'bartender' })
      const count = () => $fetch<{ statements: number, mapped: number[] }>('/api/test/mapped-statements', { query: { teamId: team.id } })
      // One candidate of each source first (a role holder, a plan holder), then many more of both.
      const first = await user('Bulkfirst', 'member.test')
      const firstSubscriber = await user('Bulkfirstsub')
      await givePlan(firstSubscriber.cookie, 'weekly')
      const before = await count()
      expect(before.mapped).toEqual(expect.arrayContaining([first.id, firstSubscriber.id]))

      const more = []
      for (let index = 0; index < 6; index++) more.push(await user(`Bulk${index}`, index % 2 ? 'member.test' : 'bar.test'))
      const subscriber = await user('Bulksub')
      await givePlan(subscriber.cookie, 'weekly')
      const after = await count()
      expect(after.mapped).toEqual(expect.arrayContaining([first.id, subscriber.id, ...more.map(item => item.id)]))
      expect(after.mapped.length).toBeGreaterThanOrEqual(before.mapped.length + 7)
      expect(after.statements).toBe(before.statements)
      // And the listing agrees with each user's own resolution.
      expect((await myTeams(subscriber.cookie)).find(grant => grant.teamId === team.id)).toMatchObject({ role: 'bartender', source: 'mapped' })
    })

    it('validates rules: a strict match, the team of the owner and a role on the ladder (400)', async () => {
      const team = await createTeam()
      const elsewhere = await createTeam({ ownerType: 'platform', ownerId: null })
      for (const body of [
        { match: { role: 'x', plan: 'y' }, teamRole: 'lead' },
        { match: { permission: 'x' }, teamRole: 'lead' },
        { match: { role: 'supervisor' }, teamRole: 'medic', teamId: team.id },
        { match: { role: 'supervisor' }, teamRole: 'nowhere' },
        { match: { role: 'supervisor' }, teamRole: 'lead', teamId: elsewhere.id },
        { match: { role: 'supervisor' }, teamRole: 'lead', ownerId: 'opr_unknown' },
      ]) {
        expect((await json(staff.cookie, 'POST', teamsApi.admin.mappings, { ownerType: 'operation', ownerId: 'opr_summer', ...body })).status, JSON.stringify(body)).toBe(400)
      }
      const listed = await ok(await json(staff.cookie, 'GET', `${teamsApi.admin.mappings}?teamId=${team.id}`)) as unknown as Json[]
      expect(listed.every(rule => rule.ownerId === 'opr_summer')).toBe(true)
    })
  })

  describe('lead policy', () => {
    it('lets someone with the lead role lead their team and not a volunteer, mapped grants included', async () => {
      const team = await createTeam()
      const leader = await user('Lead')
      const volunteer = await user('Helper')
      await ok(await addMember(team.id, leader.id, 'lead'))
      await ok(await addMember(team.id, volunteer.id, 'volunteer'))
      const lead = (cookie: string) => $fetch<Json>('/api/test/lead', { headers: { cookie }, query: { teamId: team.id } })
      expect(await lead(leader.cookie)).toEqual({ allowed: true, isTeamLead: true })
      expect(await lead(volunteer.cookie)).toEqual({ allowed: false, isTeamLead: false })

      const scoped = { ownerType: 'operation', ownerId: 'opr_priority' }
      const mappedTeam = await createTeam(scoped)
      await createRule({ ...scoped, teamId: mappedTeam.id, match: { role: 'supervisor' }, teamRole: 'coordinator', priority: 100 })
      const manager = await user('Mapped', 'bar.test')
      expect(await $fetch<Json>('/api/test/lead', { headers: { cookie: manager.cookie }, query: { teamId: mappedTeam.id } })).toEqual({ allowed: true, isTeamLead: true })
    })
  })

  describe('the team grant kind', () => {
    const grant = (cookie: string, teamId: string, minRole: string, userId?: number) =>
      $fetch<{ matches: boolean, members: number[], valid: boolean }>('/api/test/grant', { headers: { cookie }, query: { teamId, minRole, userId } })

    it('admits a member at or above the minimum role on the ladder, and lists them', async () => {
      const team = await createTeam()
      const bartender = await user('Grantbartender')
      const volunteer = await user('Grantvolunteer')
      await ok(await addMember(team.id, bartender.id, 'bartender'))
      await ok(await addMember(team.id, volunteer.id, 'volunteer'))

      expect((await grant(bartender.cookie, team.id, 'bartender')).matches).toBe(true)
      expect((await grant(bartender.cookie, team.id, 'volunteer')).matches).toBe(true)
      expect((await grant(bartender.cookie, team.id, 'lead')).matches).toBe(false)
      expect((await grant(volunteer.cookie, team.id, 'bartender')).matches).toBe(false)
      // A role that is not on the ladder admits nobody.
      expect((await grant(bartender.cookie, team.id, 'captain')).matches).toBe(false)

      const { members } = await grant(staff.cookie, team.id, 'bartender')
      expect(members).toContain(bartender.id)
      expect(members).not.toContain(volunteer.id)
      expect((await grant(staff.cookie, team.id, 'volunteer')).members).toEqual(expect.arrayContaining([bartender.id, volunteer.id]))
    })

    it('counts a mapped role, for the caller and for another user', async () => {
      const owner = { ownerType: 'operation', ownerId: 'opr_summer' }
      const team = await createTeam(owner)
      await createRule({ ...owner, teamId: team.id, match: { role: 'supervisor' }, teamRole: 'lead' })
      const mapped = await user('Grantmapped', 'bar.test')
      expect((await grant(mapped.cookie, team.id, 'lead')).matches).toBe(true)
      expect((await grant(staff.cookie, team.id, 'lead', mapped.id)).matches).toBe(true)
      // The caller's own roles are not mixed in.
      expect((await grant(staff.cookie, team.id, 'lead')).matches).toBe(false)
    })

    it('targets every team of a kind, on that kind\'s ladder', async () => {
      const kindGrant = (cookie: string, teamKind: string, minRole: string) =>
        $fetch<{ matches: boolean, members: number[], valid: boolean }>('/api/test/grant', { headers: { cookie }, query: { teamKind, minRole } })
      const north = await createTeam()
      const south = await createTeam({ ownerType: 'platform', ownerId: null })
      const aid = await createTeam({ kind: 'firstaid' })
      const bartender = await user('Kindbartender')
      const volunteer = await user('Kindvolunteer')
      const medic = await user('Kindmedic')
      await ok(await addMember(north.id, bartender.id, 'bartender'))
      await ok(await addMember(south.id, volunteer.id, 'volunteer'))
      await ok(await addMember(aid.id, medic.id, 'medic'))

      const bartenders = await kindGrant(staff.cookie, 'bar', 'bartender')
      expect(bartenders.valid).toBe(true)
      expect(bartenders.members).toContain(bartender.id)
      expect(bartenders.members).not.toContain(volunteer.id)
      expect(bartenders.members).not.toContain(medic.id)
      expect((await kindGrant(staff.cookie, 'bar', 'volunteer')).members).toEqual(expect.arrayContaining([bartender.id, volunteer.id]))

      expect((await kindGrant(bartender.cookie, 'bar', 'bartender')).matches).toBe(true)
      expect((await kindGrant(volunteer.cookie, 'bar', 'bartender')).matches).toBe(false)
      expect((await kindGrant(volunteer.cookie, 'bar', 'volunteer')).matches).toBe(true)
      expect((await kindGrant(medic.cookie, 'bar', 'volunteer')).matches).toBe(false)
      expect((await kindGrant(medic.cookie, 'firstaid', 'medic')).matches).toBe(true)

      // A role off the kind's ladder, or a kind without a ladder, admits nobody and is refused when stored.
      const offLadder = await kindGrant(bartender.cookie, 'bar', 'medic')
      expect(offLadder).toMatchObject({ matches: false, members: [], valid: false })
      expect(await kindGrant(bartender.cookie, 'galaxy', 'bartender')).toMatchObject({ matches: false, members: [], valid: false })
    })

    it('still validates a one-team grant as it was stored, and refuses a missing team', async () => {
      const team = await createTeam()
      expect((await grant(staff.cookie, team.id, 'lead')).valid).toBe(true)
      expect((await grant(staff.cookie, 'tem_missing', 'lead')).valid).toBe(false)
    })
  })

  describe('membership status', () => {
    it('lists a pending member without a grant: no read, no lead, no team grant, nothing in /me', async () => {
      const team = await createTeam()
      const pending = await user('Pending')
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.members(team.id), { userId: pending.id, role: 'lead', status: 'pending' }))

      const listed = await ok(await json(staff.cookie, 'GET', teamsApi.members(team.id))) as unknown as Json[]
      expect(listed.find(item => item.userId === pending.id)).toMatchObject({ role: 'lead', status: 'pending', source: 'explicit' })
      expect((await myTeams(pending.cookie)).find(grant => grant.teamId === team.id)).toBeUndefined()
      await expectApiError(json(pending.cookie, 'GET', teamsApi.team(team.id)), 403, 'forbidden')
      expect(await $fetch<Json>('/api/test/lead', { headers: { cookie: pending.cookie }, query: { teamId: team.id } })).toEqual({ allowed: false, isTeamLead: false })
      expect(await $fetch<Json>('/api/test/grant', { headers: { cookie: pending.cookie }, query: { teamId: team.id, minRole: 'volunteer' } }))
        .toMatchObject({ matches: false, members: [] })

      // `active` grants like `null`.
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, pending.id), { status: 'active' }))
      expect((await myTeams(pending.cookie)).find(grant => grant.teamId === team.id)).toMatchObject({ role: 'lead', source: 'explicit' })
      expect(await $fetch<Json>('/api/test/lead', { headers: { cookie: pending.cookie }, query: { teamId: team.id } })).toEqual({ allowed: true, isTeamLead: true })
    })

    it('lets an inactive or pending row override a mapped role on its team, so matches() and members() agree', async () => {
      const owner = { ownerType: 'operation', ownerId: 'opr_summer' }
      const team = await createTeam(owner)
      const other = await createTeam(owner)
      await createRule({ ...owner, teamId: team.id, match: { role: 'supervisor' }, teamRole: 'lead' })
      await createRule({ ...owner, teamId: other.id, match: { role: 'supervisor' }, teamRole: 'lead' })
      const mapped = await user('Overridden', 'bar.test')
      expect((await myTeams(mapped.cookie)).find(grant => grant.teamId === team.id)).toMatchObject({ source: 'mapped' })

      for (const status of ['inactive', 'pending']) {
        await ok(await json(staff.cookie, 'POST', teamsApi.admin.members(team.id), { userId: mapped.id, role: 'volunteer', status }))
        const grants = await myTeams(mapped.cookie)
        expect(grants.find(grant => grant.teamId === team.id), status).toBeUndefined()
        // Only this team: the rule on the other team still maps.
        expect(grants.find(grant => grant.teamId === other.id)).toMatchObject({ source: 'mapped' })
        await expectApiError(json(mapped.cookie, 'GET', teamsApi.team(team.id)), 403, 'forbidden')
        expect(await $fetch<Json>('/api/test/lead', { headers: { cookie: mapped.cookie }, query: { teamId: team.id } })).toEqual({ allowed: false, isTeamLead: false })
        const asSelf = await $fetch<Json>('/api/test/grant', { headers: { cookie: mapped.cookie }, query: { teamId: team.id, minRole: 'volunteer' } })
        const asStaff = await $fetch<Json>('/api/test/grant', { headers: { cookie: staff.cookie }, query: { teamId: team.id, minRole: 'volunteer', userId: mapped.id } })
        expect(asSelf.matches).toBe(false)
        expect(asStaff.matches).toBe(false)
        expect(asStaff.members).not.toContain(mapped.id)
        expect((await json(staff.cookie, 'DELETE', teamsApi.admin.member(team.id, mapped.id))).status).toBe(204)
      }
      // Without the row, the mapped role is back.
      expect((await myTeams(mapped.cookie)).find(grant => grant.teamId === team.id)).toMatchObject({ source: 'mapped' })
    })

    it('shows pending and inactive rows to staff and leads only', async () => {
      const team = await createTeam()
      const member = await user('Rostermember')
      const lead = await user('Rosterlead')
      const pending = await user('Rosterpending')
      const inactive = await user('Rosterinactive')
      await ok(await addMember(team.id, member.id, 'volunteer'))
      await ok(await addMember(team.id, lead.id, 'lead'))
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.members(team.id), { userId: pending.id, role: 'volunteer', status: 'pending' }))
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.members(team.id), { userId: inactive.id, role: 'bartender', status: 'inactive' }))

      const asMember = await ok(await json(member.cookie, 'GET', teamsApi.members(team.id))) as unknown as Json[]
      expect(asMember.map(item => item.userId).sort()).toEqual([member.id, lead.id].sort())
      for (const viewer of [staff, lead]) {
        const listed = await ok(await json(viewer.cookie, 'GET', teamsApi.members(team.id))) as unknown as Json[]
        expect(listed.find(item => item.userId === pending.id)).toMatchObject({ status: 'pending' })
        expect(listed.find(item => item.userId === inactive.id)).toMatchObject({ status: 'inactive' })
      }
    })

    it('fires added and removed when the status starts or ends the grant, not for rows without one', async () => {
      const team = await createTeam()
      const someone = await user('Statused')
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.members(team.id), { userId: someone.id, role: 'volunteer', status: 'pending' }))
      // A role change without a grant fires nothing; the grant starts with the role it has then.
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, someone.id), { role: 'bartender' }))
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, someone.id), { status: 'active' }))
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, someone.id), { role: 'lead' }))
      // `active` -> null both grant: nothing to tell.
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, someone.id), { status: null }))
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, someone.id), { status: 'inactive' }))
      expect((await myTeams(someone.cookie)).find(grant => grant.teamId === team.id)).toBeUndefined()
      // Deleting a row without a grant fires nothing either.
      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.member(team.id, someone.id))).status).toBe(204)

      expect((await getHooksFor(team.id)).map(hook => [hook.name, hook.role, hook.from, hook.to])).toEqual([
        ['added', 'bartender', undefined, undefined],
        ['role-changed', 'lead', 'bartender', 'lead'],
        ['removed', 'lead', undefined, undefined],
      ])
    })
  })

  describe('failing sources', () => {
    it('drops the grants of a throwing teams:roles:resolve listener and keeps explicit and role grants', async () => {
      const owner = { ownerType: 'operation', ownerId: 'opr_priority' }
      const explicitTeam = await createTeam(owner)
      const mappedTeam = await createTeam(owner)
      const manager = await user('Failing', 'bar.test')
      await ok(await addMember(explicitTeam.id, manager.id, 'volunteer'))
      await $fetch('/api/test/fail-resolve', { method: 'POST', headers: { cookie: manager.cookie } })

      const grants = await myTeams(manager.cookie)
      expect(grants.find(grant => grant.teamId === explicitTeam.id)).toMatchObject({ role: 'volunteer', source: 'explicit' })
      // The listener pushed `coordinator` with priority 1000 before throwing: dropped. Teams' own rules still apply.
      expect(grants.find(grant => grant.teamId === mappedTeam.id)).toMatchObject({ role: 'volunteer', source: 'mapped' })
      expect((await $fetch<Json>('/api/test/grant', { headers: { cookie: manager.cookie }, query: { teamId: explicitTeam.id, minRole: 'volunteer' } })).matches).toBe(true)
    })
  })

  describe('team grants for other callers', () => {
    it('evaluates a team grant for a bearer-token request', async () => {
      const team = await createTeam()
      const someone = await user('Bearer')
      await ok(await addMember(team.id, someone.id, 'bartender'))
      const token = await createToken(someone.cookie, [teamsAccess.permissions.read])
      const viaBearer = await $fetch<Json>('/api/test/grant', { headers: { authorization: `Bearer ${token}` }, query: { teamId: team.id, minRole: 'bartender' } })
      expect(viaBearer.matches).toBe(true)
    })
  })

  describe('public pages', () => {
    const anon = (path: string) => json(undefined, 'GET', path)

    it('lists only public teams with a slug to anonymous callers, with an allowlisted DTO', async () => {
      const shown = await createTeam({ kind: 'project', slug: `open-${++counter}`, public: true, contactEmail: 'team@example.test', startsAt: '2027-06-01T00:00:00.000Z', endsAt: '2027-06-30T00:00:00.000Z' })
      const hidden = await createTeam({ slug: `closed-${++counter}`, public: false })
      const noSlug = await createTeam({ public: true })
      expect(shown).toMatchObject({ public: true, contactEmail: 'team@example.test', startsAt: '2027-06-01T00:00:00.000Z' })
      const list = await ok(await anon(teamsApi.publicTeams)) as unknown as Json[]
      const slugs = list.map(team => team.slug)
      expect(slugs).toContain(shown.slug)
      expect(slugs).not.toContain(hidden.slug)
      expect(list.some(team => team.name?.en === noSlug.name.en)).toBe(false)
      const item = list.find(team => team.slug === shown.slug)!
      expect(Object.keys(item).sort()).toEqual(['description', 'endsAt', 'image', 'kind', 'kindLabel', 'name', 'section', 'slug', 'startsAt'])
      // The shipped `project` ladder's label.
      expect(item.kindLabel).toEqual({ en: 'Project', da: 'Projekt' })
    })

    it('answers 404 for a team that is not public, and for unknown or malformed slugs', async () => {
      const hidden = await createTeam({ slug: `private-${++counter}` })
      await expectApiError(anon(teamsApi.publicTeam(hidden.slug)), 404)
      await expectApiError(anon(teamsApi.publicTeam('no-such-team')), 404)
      await expectApiError(anon(teamsApi.publicTeam('Not A Slug')), 404)
    })

    it('shows only members who opted in, without ids or emails, and no form without @frigear-nu/forms', async () => {
      const team = await createTeam({ slug: `crew-${++counter}`, public: true, formRef: 'frm_missing' })
      const shy = await user('Shy')
      const proud = await user('Proud')
      const pending = await user('Pending')
      await ok(await addMember(team.id, shy.id, 'volunteer'))
      await ok(await addMember(team.id, proud.id, 'lead'))
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.members(team.id), { userId: pending.id, role: 'bartender', status: 'pending' }))
      await ok(await json(proud.cookie, 'PUT', teamsApi.me.visibility(team.id), { showPublicly: true }))
      // A pending membership does not grant: never listed, even when shown.
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, pending.id), { showPublicly: true }))

      const page = await ok(await anon(teamsApi.publicTeam(team.slug)))
      expect(page).toMatchObject({ slug: team.slug, form: null, members: [{ name: 'Proud', roleLabel: 'Lead' }] })
      expect(Object.keys(page.members[0]).sort()).toEqual(['avatar', 'name', 'roleLabel'])
      expect(JSON.stringify(page)).not.toContain('@example.com')
      expect(page).not.toHaveProperty('id')

      // The member's own teams carry the switch.
      const mine = (await myTeams(proud.cookie)).find(grant => grant.teamId === team.id)
      expect(mine).toMatchObject({ public: true, slug: team.slug, showPublicly: true })
      await ok(await json(proud.cookie, 'PUT', teamsApi.me.visibility(team.id), { showPublicly: false }))
      expect((await ok(await anon(teamsApi.publicTeam(team.slug)))).members).toEqual([])
    })

    it('records whether the member or staff set the visibility', async () => {
      const team = await createTeam({ slug: `who-${++counter}`, public: true })
      const self = await user('Selfset')
      const staffSet = await user('Staffset')
      await ok(await addMember(team.id, self.id, 'volunteer'))
      await ok(await addMember(team.id, staffSet.id, 'volunteer'))
      await ok(await json(self.cookie, 'PUT', teamsApi.me.visibility(team.id), { showPublicly: true }))
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.member(team.id, staffSet.id), { showPublicly: true }))
      const members = await ok(await json(staff.cookie, 'GET', teamsApi.members(team.id))) as unknown as Json[]
      const bySelf = members.find(member => member.userId === self.id)!
      const byStaff = members.find(member => member.userId === staffSet.id)!
      expect(bySelf).toMatchObject({ showPublicly: true, showPubliclySetBy: { userId: self.id, name: 'Selfset', self: true } })
      expect(byStaff).toMatchObject({ showPublicly: true, showPubliclySetBy: { userId: staff.id, name: 'Staff', self: false } })
      expect(typeof byStaff.showPubliclySetAt).toBe('string')
      // Somebody who is not on the team has nothing to switch.
      const outsider = await user('Outsider')
      expect((await json(outsider.cookie, 'PUT', teamsApi.me.visibility(team.id), { showPublicly: true })).status).toBeGreaterThanOrEqual(400)
      expect((await json(undefined, 'PUT', teamsApi.me.visibility(team.id), { showPublicly: true })).status).toBe(401)
    })

    it('refuses a slug in use (409) and a reserved or malformed slug (400)', async () => {
      const first = await createTeam({ slug: `taken-${++counter}` })
      await expectApiError(json(staff.cookie, 'POST', teamsApi.admin.teams, { ownerType: 'platform', kind: 'default', name: 'Again', slug: first.slug }), 409, 'conflict')
      const other = await createTeam()
      await expectApiError(json(staff.cookie, 'PATCH', teamsApi.admin.team(other.id), { slug: first.slug }), 409, 'conflict')
      for (const slug of ['public', 'me', 'images', 'Bad Slug']) {
        expect((await json(staff.cookie, 'POST', teamsApi.admin.teams, { ownerType: 'platform', kind: 'default', name: 'Reserved', slug })).status, slug).toBe(400)
      }
      expect((await json(staff.cookie, 'PATCH', teamsApi.admin.team(other.id), { startsAt: '2027-06-02T00:00:00.000Z', endsAt: '2027-06-01T00:00:00.000Z' })).status).toBe(400)
    })

    it('seeds the option\'s teams once, by slug', async () => {
      const list = await ok(await anon(teamsApi.publicTeams)) as unknown as Json[]
      expect(list.find(team => team.slug === 'seeded-project')).toMatchObject({ kind: 'project', name: { en: 'Seeded project' } })
      expect(list.some(team => team.slug === 'seeded-hidden')).toBe(false)
      const page = await ok(await anon(teamsApi.publicTeam('seeded-project')))
      expect(page.contactEmail).toBe('projects@example.test')
    })

    it('lists a project in the projects section only, and filters by section', async () => {
      const project = await createTeam({ kind: 'project', slug: `section-project-${++counter}`, public: true })
      const bar = await createTeam({ slug: `section-bar-${++counter}`, public: true })
      const projects = await ok(await anon(`${teamsApi.publicTeams}?section=projects`)) as unknown as Json[]
      const teams = await ok(await anon(`${teamsApi.publicTeams}?section=teams`)) as unknown as Json[]
      expect(projects.map(team => team.slug)).toContain(project.slug)
      expect(projects.map(team => team.slug)).not.toContain(bar.slug)
      expect(teams.map(team => team.slug)).toContain(bar.slug)
      expect(teams.map(team => team.slug)).not.toContain(project.slug)
      expect(projects.find(team => team.slug === project.slug)!.section).toBe('projects')
      expect((await ok(await anon(teamsApi.publicTeam(project.slug)))).section).toBe('projects')
      expect(await ok(await anon(`${teamsApi.publicTeams}?section=nothing-here`))).toEqual([])
      // The member's own teams carry the section to link with.
      const member = await user('Sectioned')
      await ok(await addMember(project.id, member.id, 'member'))
      expect((await myTeams(member.cookie)).find(grant => grant.teamId === project.id)).toMatchObject({ section: 'projects' })
    })

    it('moves a team asked for under another section to its own (301)', async () => {
      const project = await createTeam({ kind: 'project', name: { en: 'Redirected project' }, slug: `moved-${++counter}`, public: true })
      const shown = await user('Shownmember')
      await ok(await addMember(project.id, shown.id, 'member'))
      await ok(await json(shown.cookie, 'PUT', teamsApi.me.visibility(project.id), { showPublicly: true }))
      const wrong = await fetch(`/teams/${project.slug}`, { redirect: 'manual' })
      expect(wrong.status).toBe(301)
      expect(wrong.headers.get('location')).toBe(`/projects/${project.slug}`)
      const right = await fetch(`/projects/${project.slug}`)
      expect(right.status).toBe(200)
      const html = await right.text()
      expect(html).toContain('Redirected project')
      expect(html).toContain('Project members')
      const list = await fetch('/projects')
      expect(list.status).toBe(200)
      expect(await list.text()).toContain('Redirected project')
      expect(await (await fetch('/teams')).text()).not.toContain('Redirected project')
    }, 180_000)

    it('renders the public list and a team page', async () => {
      const team = await createTeam({ name: { en: 'Visible page team' }, slug: `visible-${++counter}`, public: true })
      const list = await fetch('/teams')
      expect(list.status).toBe(200)
      expect(await list.text()).toContain('Visible page team')
      const page = await fetch(`/teams/${team.slug}`)
      expect(page.status).toBe(200)
      expect(await page.text()).toContain('Visible page team')
      expect((await fetch('/teams/no-such-team')).status).toBe(404)
    }, 180_000)
  })

  describe('teams working on a project', () => {
    const anon = (path: string) => json(undefined, 'GET', path)

    it('links, edits and removes a team on a project, and lists both directions for staff', async () => {
      const project = await createTeam({ kind: 'project', name: { en: 'Harbour build' } })
      const bar = await createTeam({ name: { en: 'Harbour bar' } })
      const added = await ok(await json(staff.cookie, 'POST', teamsApi.admin.contributions(project.id), { teamId: bar.id, note: { en: 'Runs the bar' } }))
      expect(added).toMatchObject({
        projectTeamId: project.id,
        teamId: bar.id,
        note: { en: 'Runs the bar' },
        sort: 0,
        project: { id: project.id, kind: 'project', section: 'projects', public: false },
        team: { id: bar.id, kind: 'bar', section: 'teams' },
      })
      expect(Object.keys(added).sort()).toEqual(['createdAt', 'id', 'note', 'project', 'projectTeamId', 'sort', 'team', 'teamId', 'updatedAt'])

      const onProject = await ok(await json(staff.cookie, 'GET', teamsApi.admin.contributions(project.id)))
      expect(onProject.contributors.map((item: Json) => item.id)).toEqual([added.id])
      expect(onProject.workingOn).toEqual([])
      const onBar = await ok(await json(staff.cookie, 'GET', teamsApi.admin.contributions(bar.id)))
      expect(onBar.workingOn.map((item: Json) => item.id)).toEqual([added.id])
      expect(onBar.contributors).toEqual([])

      const edited = await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.contribution(project.id, added.id), { note: { en: 'Runs both bars' }, sort: 3 }))
      expect(edited).toMatchObject({ id: added.id, note: { en: 'Runs both bars' }, sort: 3 })
      // A link is addressed under its project only.
      await expectApiError(json(staff.cookie, 'PATCH', teamsApi.admin.contribution(bar.id, added.id), { note: 'x' }), 404, 'not_found')
      await expectApiError(json(staff.cookie, 'DELETE', teamsApi.admin.contribution(bar.id, added.id)), 404, 'not_found')

      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.contribution(project.id, added.id))).status).toBe(204)
      expect((await ok(await json(staff.cookie, 'GET', teamsApi.admin.contributions(project.id)))).contributors).toEqual([])
      await expectApiError(json(staff.cookie, 'DELETE', teamsApi.admin.contribution(project.id, added.id)), 404, 'not_found')
    })

    it('refuses a duplicate (409), the team itself, an unknown team and a bad body (400)', async () => {
      const project = await createTeam({ kind: 'project' })
      const bar = await createTeam()
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.contributions(project.id), { teamId: bar.id }))
      await expectApiError(json(staff.cookie, 'POST', teamsApi.admin.contributions(project.id), { teamId: bar.id }), 409, 'conflict')
      expect((await json(staff.cookie, 'POST', teamsApi.admin.contributions(project.id), { teamId: project.id })).status).toBe(400)
      expect((await json(staff.cookie, 'POST', teamsApi.admin.contributions(project.id), { teamId: 'tem_missing' })).status).toBe(400)
      expect((await json(staff.cookie, 'POST', teamsApi.admin.contributions(project.id), { note: 'x' })).status).toBe(400)
      await expectApiError(json(staff.cookie, 'POST', teamsApi.admin.contributions('tem_missing'), { teamId: bar.id }), 404, 'not_found')
      // The other way round is a link of its own: a team may also work on a project's own team.
      expect((await json(staff.cookie, 'POST', teamsApi.admin.contributions(bar.id), { teamId: project.id })).status).toBe(201)
    })

    it('keeps the routes behind teams:manage', async () => {
      const project = await createTeam({ kind: 'project' })
      const bar = await createTeam()
      const added = await ok(await json(staff.cookie, 'POST', teamsApi.admin.contributions(project.id), { teamId: bar.id }))
      const nobody = await user('Nolinks')
      expect((await json(undefined, 'GET', teamsApi.admin.contributions(project.id))).status).toBe(401)
      await expectApiError(json(nobody.cookie, 'GET', teamsApi.admin.contributions(project.id)), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'POST', teamsApi.admin.contributions(project.id), { teamId: bar.id }), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'PATCH', teamsApi.admin.contribution(project.id, added.id), { note: 'x' }), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'DELETE', teamsApi.admin.contribution(project.id, added.id)), 403, 'forbidden')
      // Nothing answers 404 before 403.
      await expectApiError(json(nobody.cookie, 'GET', teamsApi.admin.contributions('tem_missing')), 403, 'forbidden')
      const readOnly = apiClient({ bearer: await createToken(staff.cookie, [teamsAccess.permissions.read]) })
      await expectApiError(readOnly.json('GET', teamsApi.admin.contributions(project.id)), 403, 'insufficient_scope')
    })

    it('lists only the public teams on a public project, and the public projects a team works on', async () => {
      const project = await createTeam({ kind: 'project', name: { en: 'Open project' }, slug: `links-project-${++counter}`, public: true })
      const hiddenProject = await createTeam({ kind: 'project', slug: `links-hidden-${++counter}`, public: false })
      const shown = await createTeam({ name: { en: 'Shown crew' }, slug: `links-shown-${++counter}`, public: true })
      const hidden = await createTeam({ name: { en: 'Hidden crew' }, slug: `links-private-${++counter}`, public: false })
      const noSlug = await createTeam({ name: { en: 'Slugless crew' }, public: true })
      for (const teamId of [hidden.id, shown.id, noSlug.id]) {
        await ok(await json(staff.cookie, 'POST', teamsApi.admin.contributions(project.id), { teamId, note: teamId === shown.id ? { en: 'Builds the stage' } : null }))
      }
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.contributions(hiddenProject.id), { teamId: shown.id }))

      const page = await ok(await anon(teamsApi.publicTeam(project.slug)))
      expect(page.contributors).toEqual([{
        slug: shown.slug,
        section: 'teams',
        kindLabel: 'Bar',
        name: { en: 'Shown crew' },
        image: null,
        note: { en: 'Builds the stage' },
      }])
      expect(page.workingOn).toEqual([])
      expect(JSON.stringify(page)).not.toContain('Hidden crew')
      expect(JSON.stringify(page)).not.toContain('Slugless crew')
      expect(JSON.stringify(page)).not.toContain(shown.id)

      // The team's page lists the public project only, in its own section.
      const teamPage = await ok(await anon(teamsApi.publicTeam(shown.slug)))
      expect(teamPage.workingOn).toEqual([expect.objectContaining({ slug: project.slug, section: 'projects', kindLabel: { en: 'Project', da: 'Projekt' }, note: { en: 'Builds the stage' } })])
      expect(teamPage.workingOn).toHaveLength(1)
      expect(teamPage.contributors).toEqual([])

      const html = await (await fetch(`/projects/${project.slug}`)).text()
      expect(html).toContain('Teams on this project')
      expect(html).toContain('Shown crew')
      expect(html).toContain(`/teams/${shown.slug}`)
      const teamHtml = await (await fetch(`/teams/${shown.slug}`)).text()
      expect(teamHtml).toContain('Working on')
      expect(teamHtml).toContain(`/projects/${project.slug}`)
    }, 180_000)

    it('shows the section on the admin team page', async () => {
      const project = await createTeam({ kind: 'project', name: { en: 'Admin linked project' } })
      const bar = await createTeam({ name: { en: 'Admin linked bar' } })
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.contributions(project.id), { teamId: bar.id }))
      const projectHtml = await (await fetch(`/admin/teams/${project.id}`, { headers: { cookie: staff.cookie } })).text()
      expect(projectHtml).toContain('Teams on this project')
      expect(projectHtml).toContain('Admin linked bar')
      const barHtml = await (await fetch(`/admin/teams/${bar.id}`, { headers: { cookie: staff.cookie } })).text()
      expect(barHtml).toContain('Related teams')
      expect(barHtml).toContain('Working on')
      expect(barHtml).toContain('Admin linked project')
    }, 180_000)
  })

  describe('pages', () => {
    it('renders the team list and a team page for staff', async () => {
      const team = await createTeam({ name: 'Page test bar' })
      const list = await fetch('/admin/teams', { headers: { cookie: staff.cookie } })
      expect(list.status).toBe(200)
      expect(await list.text()).toContain('Teams')
      const page = await fetch(`/admin/teams/${team.id}`, { headers: { cookie: staff.cookie } })
      expect(page.status).toBe(200)
      const html = await page.text()
      expect(html).toContain('Page test bar')
      expect(html).toContain('Role mapping rules')
    }, 180_000)

    it('keeps the admin pages behind teams:manage', async () => {
      const nobody = await user('Pagenobody')
      const html = await (await fetch('/admin/teams', { headers: { cookie: nobody.cookie } })).text()
      expect(html).toContain('You do not have access to teams')
    }, 180_000)
  })
})
