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

/** The first bytes of a PNG of `width` by `height`: what the image upload reads its type and size from. */
function pngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(64)
  bytes.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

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
  const createProject = async (overrides: Json = {}): Promise<Json> => ok(await json(staff.cookie, 'POST', teamsApi.admin.projects, {
    ownerType: 'platform',
    name: { en: `Project ${++counter}`, da: `Projekt ${counter}` },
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

    it('deletes a team with its members, its own rules and its project links (foreign key cascades)', async () => {
      const team = await createTeam()
      const someone = await user('Gone')
      await ok(await addMember(team.id, someone.id, 'volunteer'))
      await createRule({ teamId: team.id, match: { role: 'supervisor' }, teamRole: 'bartender' })
      const project = await createProject()
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { teamId: team.id }))
      const rows = () => $fetch<Json>('/api/test/member-rows', { query: { teamId: team.id } })
      expect(await rows()).toEqual({ members: 1, rules: 1, projects: 1 })
      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.team(team.id))).status).toBe(204)
      expect(await rows()).toEqual({ members: 0, rules: 0, projects: 0 })
      // The project stays, without the team.
      expect(await ok(await json(staff.cookie, 'GET', teamsApi.admin.projectTeams(project.id)))).toEqual([])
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
      const shown = await createTeam({ kind: 'crew', slug: `open-${++counter}`, public: true, contactEmail: 'team@example.test', startsAt: '2027-06-01T00:00:00.000Z', endsAt: '2027-06-30T00:00:00.000Z' })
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
      // The `crew` ladder's label.
      expect(item.kindLabel).toEqual({ en: 'Crew', da: 'Crew' })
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

    it('seeds the option\'s teams and projects once, by slug', async () => {
      const list = await ok(await anon(teamsApi.publicTeams)) as unknown as Json[]
      expect(list.find(team => team.slug === 'seeded-crew')).toMatchObject({ kind: 'crew', name: { en: 'Seeded crew' } })
      expect(list.some(team => team.slug === 'seeded-hidden')).toBe(false)
      expect((await ok(await anon(teamsApi.publicTeam('seeded-crew')))).contactEmail).toBe('crews@example.test')
      const projects = await ok(await anon(teamsApi.publicProjects)) as unknown as Json[]
      expect(projects.find(project => project.slug === 'seeded-project')).toMatchObject({ name: { en: 'Seeded project' } })
      expect((await ok(await anon(teamsApi.publicProject('seeded-project')))).contactEmail).toBe('projects@example.test')
    })

    it('lists a crew in its own section only, and filters by section', async () => {
      const project = await createTeam({ kind: 'crew', slug: `section-crew-${++counter}`, public: true })
      const bar = await createTeam({ slug: `section-bar-${++counter}`, public: true })
      const projects = await ok(await anon(`${teamsApi.publicTeams}?section=crews`)) as unknown as Json[]
      const teams = await ok(await anon(`${teamsApi.publicTeams}?section=teams`)) as unknown as Json[]
      expect(projects.map(team => team.slug)).toContain(project.slug)
      expect(projects.map(team => team.slug)).not.toContain(bar.slug)
      expect(teams.map(team => team.slug)).toContain(bar.slug)
      expect(teams.map(team => team.slug)).not.toContain(project.slug)
      expect(projects.find(team => team.slug === project.slug)!.section).toBe('crews')
      expect((await ok(await anon(teamsApi.publicTeam(project.slug)))).section).toBe('crews')
      expect(await ok(await anon(`${teamsApi.publicTeams}?section=nothing-here`))).toEqual([])
      // The member's own teams carry the section to link with.
      const member = await user('Sectioned')
      await ok(await addMember(project.id, member.id, 'member'))
      expect((await myTeams(member.cookie)).find(grant => grant.teamId === project.id)).toMatchObject({ section: 'crews' })
    })

    it('moves a team asked for under another section to its own (301)', async () => {
      const project = await createTeam({ kind: 'crew', name: { en: 'Redirected crew' }, slug: `moved-${++counter}`, public: true })
      const shown = await user('Shownmember')
      await ok(await addMember(project.id, shown.id, 'member'))
      await ok(await json(shown.cookie, 'PUT', teamsApi.me.visibility(project.id), { showPublicly: true }))
      const wrong = await fetch(`/teams/${project.slug}`, { redirect: 'manual' })
      expect(wrong.status).toBe(301)
      expect(wrong.headers.get('location')).toBe(`/crews/${project.slug}`)
      const right = await fetch(`/crews/${project.slug}`)
      expect(right.status).toBe(200)
      const html = await right.text()
      expect(html).toContain('Redirected crew')
      expect(html).toContain('Crew members')
      const list = await fetch('/crews')
      expect(list.status).toBe(200)
      expect(await list.text()).toContain('Redirected crew')
      expect(await (await fetch('/teams')).text()).not.toContain('Redirected crew')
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

  describe('projects', () => {
    const anon = (path: string) => json(undefined, 'GET', path)

    it('creates, edits and deletes a project with a staff DTO', async () => {
      const project = await createProject({ name: { en: 'Harbour build' }, slug: `harbour-${++counter}`, startsAt: '2027-06-01T00:00:00.000Z', endsAt: '2027-06-30T00:00:00.000Z' })
      expect(project.id).toMatch(/^prj_/)
      expect(project).toMatchObject({ ownerType: 'platform', ownerId: null, public: false, memberCount: 0, teamCount: 0, ownerLabel: null })
      expect(Object.keys(project).sort()).toEqual(['contactEmail', 'content', 'createdAt', 'description', 'endsAt', 'formRef', 'id', 'image', 'memberCount', 'name', 'ownerId', 'ownerLabel', 'ownerType', 'public', 'slug', 'sort', 'startsAt', 'teamCount', 'updatedAt'])
      const edited = await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.project(project.id), { name: { en: 'Harbour build 2027' }, public: true }))
      expect(edited).toMatchObject({ name: { en: 'Harbour build 2027' }, public: true })
      const listed = await ok(await json(staff.cookie, 'GET', `${teamsApi.admin.projects}?q=harbour`))
      expect(listed.items.map((item: Json) => item.id)).toContain(project.id)
      // 409 for a URL name in use, 400 for a reserved one, an end before the start or an unknown owner.
      await expectApiError(json(staff.cookie, 'POST', teamsApi.admin.projects, { ownerType: 'platform', name: 'Again', slug: project.slug }), 409, 'conflict')
      expect((await json(staff.cookie, 'POST', teamsApi.admin.projects, { ownerType: 'platform', name: 'Reserved', slug: 'public' })).status).toBe(400)
      expect((await json(staff.cookie, 'PATCH', teamsApi.admin.project(project.id), { startsAt: '2027-07-02T00:00:00.000Z' })).status).toBe(400)
      expect((await json(staff.cookie, 'POST', teamsApi.admin.projects, { ownerType: 'operation', ownerId: 'opr_unknown', name: 'Nowhere' })).status).toBe(400)
      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.project(project.id))).status).toBe(204)
      await expectApiError(json(staff.cookie, 'GET', teamsApi.admin.project(project.id)), 404, 'not_found')
    })

    it('filters the staff list by status, from the dates', async () => {
      const day = 24 * 60 * 60 * 1000
      const iso = (offset: number) => new Date(Date.now() + offset * day).toISOString()
      const upcoming = await createProject({ startsAt: iso(30), endsAt: iso(40) })
      const running = await createProject({ startsAt: iso(-1), endsAt: iso(1) })
      const undated = await createProject()
      const ended = await createProject({ startsAt: iso(-40), endsAt: iso(-30) })
      const ids = async (status: string) => (await ok(await json(staff.cookie, 'GET', `${teamsApi.admin.projects}?status=${status}&pageSize=100`))).items.map((item: Json) => item.id)
      const active = await ids('active')
      expect(active).toEqual(expect.arrayContaining([running.id, undated.id]))
      expect(active).not.toContain(upcoming.id)
      expect(active).not.toContain(ended.id)
      expect(await ids('upcoming')).toContain(upcoming.id)
      expect(await ids('ended')).toEqual(expect.arrayContaining([ended.id]))
      expect(await ids('ended')).not.toContain(running.id)
    })

    it('adds, edits and removes project leads and members (409 for a duplicate, 400 for an unknown user or role)', async () => {
      const project = await createProject()
      const lead = await user('Projectlead')
      const added = await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectMembers(project.id), { userId: lead.id, role: 'lead' }))
      expect(added).toMatchObject({ projectId: project.id, userId: lead.id, role: 'lead', name: 'Projectlead', showPublicly: false })
      expect(added.id).toMatch(/^prm_/)
      expect(added.email).toMatch(/@example\.com$/)
      await expectApiError(json(staff.cookie, 'POST', teamsApi.admin.projectMembers(project.id), { userId: lead.id, role: 'member' }), 409, 'conflict')
      expect((await json(staff.cookie, 'POST', teamsApi.admin.projectMembers(project.id), { userId: 999_999, role: 'member' })).status).toBe(400)
      expect((await json(staff.cookie, 'POST', teamsApi.admin.projectMembers(project.id), { userId: lead.id, role: 'boss' })).status).toBe(400)
      const edited = await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.projectMember(project.id, added.id), { role: 'member', showPublicly: true }))
      expect(edited).toMatchObject({ role: 'member', showPublicly: true, showPubliclySetBy: { userId: staff.id, self: false } })
      expect((await ok(await json(staff.cookie, 'GET', teamsApi.admin.project(project.id)))).memberCount).toBe(1)
      // A member is addressed under its project only.
      const other = await createProject()
      await expectApiError(json(staff.cookie, 'DELETE', teamsApi.admin.projectMember(other.id, added.id)), 404, 'not_found')
      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.projectMember(project.id, added.id))).status).toBe(204)
      expect(await ok(await json(staff.cookie, 'GET', teamsApi.admin.projectMembers(project.id)))).toEqual([])
    })

    it('lets a member show themselves on the project page through /me visibility', async () => {
      const project = await createProject({ slug: `visible-project-${++counter}`, public: true })
      const someone = await user('Selfshown')
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectMembers(project.id), { userId: someone.id, role: 'member' }))
      const saved = await ok(await json(someone.cookie, 'PUT', teamsApi.me.visibility(project.id), { showPublicly: true }))
      expect(saved).toMatchObject({ showPublicly: true, showPubliclySetBy: { userId: someone.id, self: true } })
      expect(saved).not.toHaveProperty('email')
      expect((await ok(await anon(teamsApi.publicProject(project.slug)))).members).toEqual([{ name: 'Selfshown', avatar: null, role: 'member' }])
      const outsider = await user('Notonproject')
      await expectApiError(json(outsider.cookie, 'PUT', teamsApi.me.visibility(project.id), { showPublicly: true }), 404, 'not_found')
    })

    it('links, edits and removes a team on a project, and lists the team\'s projects for staff', async () => {
      const project = await createProject({ name: { en: 'Linked project' } })
      const bar = await createTeam({ name: { en: 'Linked bar' } })
      const added = await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { teamId: bar.id, note: { en: 'Runs the bar' } }))
      expect(added).toMatchObject({
        projectId: project.id,
        teamId: bar.id,
        note: { en: 'Runs the bar' },
        sort: 0,
        project: { id: project.id, public: false },
        team: { id: bar.id, kind: 'bar', section: 'teams' },
      })
      expect(added.id).toMatch(/^ptm_/)
      expect(Object.keys(added).sort()).toEqual(['createdAt', 'id', 'note', 'project', 'projectId', 'sort', 'team', 'teamId', 'updatedAt'])
      expect((await ok(await json(staff.cookie, 'GET', teamsApi.admin.teamProjects(bar.id)))).map((link: Json) => link.id)).toEqual([added.id])
      expect((await ok(await json(staff.cookie, 'GET', teamsApi.admin.project(project.id)))).teamCount).toBe(1)

      const edited = await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.projectTeam(project.id, added.id), { note: { en: 'Runs both bars' }, sort: 3 }))
      expect(edited).toMatchObject({ id: added.id, note: { en: 'Runs both bars' }, sort: 3 })
      const other = await createProject()
      await expectApiError(json(staff.cookie, 'PATCH', teamsApi.admin.projectTeam(other.id, added.id), { note: 'x' }), 404, 'not_found')

      // 409 for a duplicate, 400 for an unknown team or a bad body, 404 for an unknown project.
      await expectApiError(json(staff.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { teamId: bar.id }), 409, 'conflict')
      expect((await json(staff.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { teamId: 'tem_missing' })).status).toBe(400)
      expect((await json(staff.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { note: 'x' })).status).toBe(400)
      await expectApiError(json(staff.cookie, 'POST', teamsApi.admin.projectTeams('prj_missing'), { teamId: bar.id }), 404, 'not_found')

      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.projectTeam(project.id, added.id))).status).toBe(204)
      expect(await ok(await json(staff.cookie, 'GET', teamsApi.admin.projectTeams(project.id)))).toEqual([])
    })

    it('deletes a project with its members and team links; the teams stay', async () => {
      const project = await createProject()
      const bar = await createTeam()
      const someone = await user('Projectgone')
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectMembers(project.id), { userId: someone.id, role: 'lead' }))
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { teamId: bar.id }))
      const rows = () => $fetch<Json>('/api/test/member-rows', { query: { projectId: project.id } })
      expect(await rows()).toEqual({ members: 1, teams: 1 })
      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.project(project.id))).status).toBe(204)
      expect(await rows()).toEqual({ members: 0, teams: 0 })
      expect(await ok(await json(staff.cookie, 'GET', teamsApi.admin.team(bar.id)))).toMatchObject({ id: bar.id })
      expect(await ok(await json(staff.cookie, 'GET', teamsApi.admin.teamProjects(bar.id)))).toEqual([])
    })

    it('keeps the project routes behind teams:manage', async () => {
      const project = await createProject()
      const bar = await createTeam()
      const link = await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { teamId: bar.id }))
      const nobody = await user('Noprojects')
      expect((await json(undefined, 'GET', teamsApi.admin.projects)).status).toBe(401)
      expect((await json(undefined, 'GET', teamsApi.admin.project(project.id))).status).toBe(401)
      await expectApiError(json(nobody.cookie, 'GET', teamsApi.admin.projects), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'POST', teamsApi.admin.projects, { ownerType: 'platform', name: 'x' }), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'PATCH', teamsApi.admin.project(project.id), { name: 'x' }), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'GET', teamsApi.admin.projectMembers(project.id)), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { teamId: bar.id }), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'DELETE', teamsApi.admin.projectTeam(project.id, link.id)), 403, 'forbidden')
      await expectApiError(json(nobody.cookie, 'GET', teamsApi.admin.teamProjects(bar.id)), 403, 'forbidden')
      // Nothing answers 404 before 403.
      await expectApiError(json(nobody.cookie, 'GET', teamsApi.admin.project('prj_missing')), 403, 'forbidden')
      const readOnly = apiClient({ bearer: await createToken(staff.cookie, [teamsAccess.permissions.read]) })
      await expectApiError(readOnly.json('GET', teamsApi.admin.projects), 403, 'insufficient_scope')
      const manage = apiClient({ bearer: await createToken(staff.cookie, [teamsAccess.permissions.manage]) })
      expect((await manage.json<Json>('GET', teamsApi.admin.projects)).items).toBeDefined()
      // teams:* manages projects but never sees emails (teams:pii).
      const wild = apiClient({ bearer: await createToken(staff.cookie, ['teams:*']) })
      const someone = await user('Wildseen')
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectMembers(project.id), { userId: someone.id, role: 'member' }))
      const members = await wild.json<Json[]>('GET', teamsApi.admin.projectMembers(project.id))
      expect(members.length).toBe(1)
      expect(members.every(member => !('email' in member))).toBe(true)
    })

    it('shows only public projects, public teams and opted-in people on the public pages, with no ids', async () => {
      const project = await createProject({ name: { en: 'Open project' }, slug: `open-project-${++counter}`, public: true, contactEmail: 'open@example.test' })
      const hiddenProject = await createProject({ name: { en: 'Hidden project' }, slug: `hidden-project-${++counter}`, public: false })
      const noSlug = await createProject({ name: { en: 'Slugless project' }, public: true })
      const shown = await createTeam({ name: { en: 'Shown crew' }, slug: `links-shown-${++counter}`, public: true })
      const hidden = await createTeam({ name: { en: 'Hidden crew' }, slug: `links-private-${++counter}`, public: false })
      for (const teamId of [hidden.id, shown.id]) {
        await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { teamId, note: teamId === shown.id ? { en: 'Builds the stage' } : null }))
      }
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectTeams(hiddenProject.id), { teamId: shown.id }))
      const lead = await user('Openlead')
      const shy = await user('Shylead')
      const leadRow = await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectMembers(project.id), { userId: lead.id, role: 'lead' }))
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectMembers(project.id), { userId: shy.id, role: 'member' }))
      await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.projectMember(project.id, leadRow.id), { showPublicly: true }))

      const list = await ok(await anon(teamsApi.publicProjects)) as unknown as Json[]
      const slugs = list.map(item => item.slug)
      expect(slugs).toContain(project.slug)
      expect(slugs).not.toContain(hiddenProject.slug)
      expect(list.some(item => item.name?.en === noSlug.name.en)).toBe(false)
      expect(Object.keys(list.find(item => item.slug === project.slug)!).sort()).toEqual(['description', 'endsAt', 'image', 'name', 'slug', 'startsAt'])

      const page = await ok(await anon(teamsApi.publicProject(project.slug)))
      expect(page).toMatchObject({ slug: project.slug, contactEmail: 'open@example.test', form: null })
      expect(page.members).toEqual([{ name: 'Openlead', avatar: null, role: 'lead' }])
      expect(page.teams).toEqual([{ slug: shown.slug, section: 'teams', kindLabel: 'Bar', name: { en: 'Shown crew' }, image: null, note: { en: 'Builds the stage' } }])
      const text = JSON.stringify(page)
      for (const leak of ['Hidden crew', 'Shylead', shown.id, project.id, '@example.com']) expect(text).not.toContain(leak)
      expect(page).not.toHaveProperty('id')
      await expectApiError(anon(teamsApi.publicProject(hiddenProject.slug)), 404)
      await expectApiError(anon(teamsApi.publicProject('no-such-project')), 404)
      await expectApiError(anon(teamsApi.publicProject('Not A Slug')), 404)

      // The team's public page lists its public projects only.
      const teamPage = await ok(await anon(teamsApi.publicTeam(shown.slug)))
      expect(teamPage.projects).toEqual([{ slug: project.slug, name: { en: 'Open project' }, image: null, note: { en: 'Builds the stage' } }])
      expect(teamPage).not.toHaveProperty('contributors')
      expect(teamPage).not.toHaveProperty('workingOn')
    })

    it('stores the page body per language, and shows it on the public page only', async () => {
      const body = '## Plan\n\n::content-collapsible{label="Read more"}\nHidden text\n::\n\nCall :icon{name="i-lucide-phone"}'
      const project = await createProject({ slug: `content-${++counter}`, public: true, content: { en: body, da: '' } })
      expect(project.content).toEqual({ en: body })
      const edited = await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.project(project.id), { content: { en: body, da: '## Plan på dansk' } }))
      expect(edited.content).toEqual({ en: body, da: '## Plan på dansk' })
      const page = await ok(await json(undefined, 'GET', teamsApi.publicProject(project.slug)))
      expect(page.content).toEqual({ en: body, da: '## Plan på dansk' })
      const list = await ok(await json(undefined, 'GET', teamsApi.publicProjects)) as unknown as Json[]
      expect(list.find(item => item.slug === project.slug)).not.toHaveProperty('content')
      // Empty texts clear it; a text over the limit is refused.
      expect((await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.project(project.id), { content: { en: ' ', da: '' } }))).content).toBeNull()
      expect((await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.project(project.id), { content: 'Same everywhere' }))).content).toBe('Same everywhere')
      expect((await ok(await json(staff.cookie, 'PATCH', teamsApi.admin.project(project.id), { content: null }))).content).toBeNull()
      expect((await json(staff.cookie, 'PATCH', teamsApi.admin.project(project.id), { content: 'x'.repeat(100_001) })).status).toBe(400)
    })

    it('uploads images for the page body, serves them publicly and deletes them with the project', async () => {
      const project = await createProject()
      const upload = (cookie: string | undefined, bytes: Uint8Array, type = 'image/png', name = 'photo.png') => {
        const body = new FormData()
        body.append('file', new Blob([bytes as BlobPart], { type }), name)
        return fetch(teamsApi.admin.projectContentImages(project.id), { method: 'POST', body, headers: cookie ? { cookie } : {} })
      }
      const response = await upload(staff.cookie, pngBytes(40, 30))
      expect(response.status, await response.clone().text()).toBe(201)
      const saved = await response.json() as Json
      expect(saved.file).toMatch(/^content-[0-9a-f]+\.png$/)
      expect(saved.url).toBe(teamsApi.projectImage(project.id, saved.file))
      // Served publicly (also before the project is public), like the project's image.
      const image = await fetch(saved.url)
      expect(image.status).toBe(200)
      expect(image.headers.get('content-type')).toBe('image/png')
      expect(image.headers.get('x-content-type-options')).toBe('nosniff')

      // Not an image: 415. No file: 400. Anonymous: 401. No rights: 403.
      await expectApiError(upload(staff.cookie, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml', 'x.svg'), 415, 'unsupported_media_type')
      const empty = new FormData()
      empty.append('other', 'x')
      expect((await fetch(teamsApi.admin.projectContentImages(project.id), { method: 'POST', body: empty, headers: { cookie: staff.cookie } })).status).toBe(400)
      await expectApiError(upload(undefined, pngBytes(10, 10)), 401)
      const nobody = await user('Contentnobody')
      await expectApiError(upload(nobody.cookie, pngBytes(10, 10)), 403, 'forbidden')
      await expectApiError(json(staff.cookie, 'GET', teamsApi.projectImage(project.id, 'content-0000.svg')), 404)

      expect((await json(staff.cookie, 'DELETE', teamsApi.admin.project(project.id))).status).toBe(204)
      expect((await fetch(saved.url)).status).toBe(404)
    })

    it('renders the public project pages, and links the team page to its project', async () => {
      const project = await createProject({ name: { en: 'Rendered project' }, slug: `rendered-${++counter}`, public: true, content: { en: 'A **bold body** & more' } })
      const team = await createTeam({ name: { en: 'Rendered crew' }, slug: `rendered-crew-${++counter}`, public: true })
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { teamId: team.id }))
      const list = await fetch('/projects')
      expect(list.status).toBe(200)
      expect(await list.text()).toContain('Rendered project')
      const page = await fetch(`/projects/${project.slug}`)
      expect(page.status).toBe(200)
      const html = await page.text()
      expect(html).toContain('Rendered project')
      expect(html).toContain('Teams on this project')
      // Without MDC in the app, the body goes through the safe plain renderer.
      expect(html).toContain('<strong>bold body</strong> &amp; more')
      expect(html).toContain(`/teams/${team.slug}`)
      expect((await fetch('/projects/no-such-project')).status).toBe(404)
      const teamHtml = await (await fetch(`/teams/${team.slug}`)).text()
      expect(teamHtml).toContain(`/projects/${project.slug}`)
    }, 180_000)

    it('renders the admin project list and page, and the projects on the admin team page', async () => {
      const project = await createProject({ name: { en: 'Admin rendered project' } })
      const bar = await createTeam({ name: { en: 'Admin rendered bar' } })
      await ok(await json(staff.cookie, 'POST', teamsApi.admin.projectTeams(project.id), { teamId: bar.id }))
      const list = await fetch('/admin/projects', { headers: { cookie: staff.cookie } })
      expect(list.status).toBe(200)
      const listHtml = await list.text()
      expect(listHtml).toContain('Projects')
      expect(listHtml).toContain('Admin rendered project')
      const projectHtml = await (await fetch(`/admin/projects/${project.id}`, { headers: { cookie: staff.cookie } })).text()
      expect(projectHtml).toContain('Teams on this project')
      expect(projectHtml).toContain('Project leads and members')
      expect(projectHtml).toContain('No page yet')
      expect(projectHtml).toContain('Write page')
      expect(projectHtml).toContain('Admin rendered bar')
      const barHtml = await (await fetch(`/admin/teams/${bar.id}`, { headers: { cookie: staff.cookie } })).text()
      expect(barHtml).toContain('Admin rendered project')
      expect(barHtml).not.toContain('Teams and projects')
      const nobody = await user('Projectpagenobody')
      expect(await (await fetch('/admin/projects', { headers: { cookie: nobody.cookie } })).text()).toContain('You do not have access to projects')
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

  // The generated demo data (`runtime/server/seed.ts`) through the dev task: users, then teams on the platform (the
  // fixture has no operations). Last in the file: seeded user ids sit in the reserved range, and users registered
  // after them would too.
  describe('seed', () => {
    const task = (name: string, payload: Json = {}) => $fetch<{ result: Json[] }>(`/_nitro/tasks/${name}`, { method: 'POST', body: { payload } })

    it('writes neutral teams with members and a project, and removes them again', async () => {
      const today = new Date().toISOString().slice(0, 10)
      const { result } = await task('db:seed', { now: today })
      const step = result.find(entry => entry.step === 'teams')!
      expect(step.tables).toEqual(expect.arrayContaining([
        expect.objectContaining({ table: 'teams', inserted: 3 }),
        expect.objectContaining({ table: 'team_members', inserted: 12 }),
        expect.objectContaining({ table: 'projects', inserted: 1 }),
        expect.objectContaining({ table: 'project_teams', inserted: 2 }),
      ]))

      const team = await ok(await json(undefined, 'GET', teamsApi.publicTeam('demo-team-1')))
      expect(team).toMatchObject({ name: 'Team 1' })
      const admin = await ok(await json(staff.cookie, 'GET', `${teamsApi.admin.teams}?q=${encodeURIComponent('Team 2')}`))
      const seeded = admin.items.find((item: Json) => item.slug === 'demo-team-2')
      expect(seeded).toMatchObject({ kind: 'default', ownerType: 'platform' })
      const list = await ok(await json(staff.cookie, 'GET', teamsApi.members(seeded.id))) as unknown as Json[]
      expect(list).toHaveLength(4)
      expect(list.filter(member => member.role === 'lead')).toHaveLength(1)
      expect(await ok(await json(undefined, 'GET', teamsApi.publicProject('demo-project-1')))).toMatchObject({ name: 'Project 1' })

      // A second run finds every row and writes nothing.
      const again = (await task('db:seed', { now: today })).result.find(entry => entry.step === 'teams')!
      expect(again.tables.every((table: Json) => table.inserted === 0)).toBe(true)

      const removed = await task('db:seed:reset')
      expect(removed.result).toEqual(expect.arrayContaining([{ table: 'teams', deleted: 3 }, { table: 'team_members', deleted: 12 }]))
      await expectApiError(json(undefined, 'GET', teamsApi.publicTeam('demo-team-1')), 404)
    })
  })
})
