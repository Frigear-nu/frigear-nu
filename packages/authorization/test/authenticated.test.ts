import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, describe, it, expect } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { createHmac } from 'node:crypto'
import { authApi } from '@frigear-nu/auth/api'
import type { AccessDto } from '@frigear-nu/auth/policies'
import { authorizationApi } from '../src/runtime/utils/api'
import type { AuthorizationRoleDto, AuthorizationRoleMatrixDto, AuthorizationRoleSummaryDto, AuthorizationRoleUsersPageDto, AuthorizationUserRolesDto } from '../src/runtime/utils/api'

const password = 'supersecret123'

async function register(name: string, email: string) {
  const response = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  })
  const body = await response.text()
  expect(response.status, body).toBe(201)
  const cookie = response.headers.get('set-cookie')
  if (!cookie) throw new Error('Expected a session cookie after registering.')
  return { cookie, id: (JSON.parse(body) as { id: number }).id }
}

const as = (cookie?: string) => ({ headers: cookie ? { cookie } : {} })
const seedRoles = (email: string, roles: string[], source: 'manual' | 'sso' | 'migrated' = 'manual') =>
  $fetch('/api/test/roles', { method: 'POST', body: { email, roles, source } })
const access = (cookie: string) => $fetch<AccessDto>(authApi.me.access, as(cookie))

async function putRoles(cookie: string, id: number, roles: string[]) {
  return fetch(authorizationApi.admin.userRoles(id), {
    method: 'PUT',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ roles }),
  })
}

async function expectError(response: Response, status: number, code?: string) {
  const body = await response.text()
  expect(response.status, body).toBe(status)
  if (code) expect(JSON.parse(body)).toMatchObject({ data: { code } })
  return body
}

describe('authorization (authenticated)', async () => {
  const dataDir = fileURLToPath(new URL('./fixtures/authenticated/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/authenticated', import.meta.url)),
    // Dev mode lets NuxtHub apply the committed sqlite migrations on startup.
    dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000,
  })

  let ada: { cookie: string, id: number }
  let grace: { cookie: string, id: number }

  it('gives new users the default role, and an admin through the role provider', async () => {
    ada = await register('Ada', 'ada@example.com')
    grace = await register('Grace', 'grace@example.com')
    await seedRoles('grace@example.com', ['admin'])

    const mine = await access(ada.cookie)
    expect(mine).toMatchObject({ kind: 'session', roles: ['user'] })
    expect(mine.permissions).toContain('reports:read')
    expect(mine.permissions).not.toContain('reports:write')

    // Roles are read fresh: no new sign-in needed.
    const admin = await access(grace.cookie)
    expect(admin.roles).toEqual(expect.arrayContaining(['admin', 'user']))
    expect(admin.permissions).toEqual(expect.arrayContaining(['admin:access', 'reports:write', 'roles:assign', 'roles:read']))
  })

  it('gives `auto` roles to everyone meeting their requirements', async () => {
    const member = await register('Meg', 'meg@member.test')
    const mine = await access(member.cookie)
    expect(mine.roles).toEqual(expect.arrayContaining(['member', 'user']))
    expect(mine.permissions).toContain('member-area:view')
    expect((await access(ada.cookie)).permissions).not.toContain('member-area:view')
  })

  describe('route rules', () => {
    const page = (path: string, cookie?: string) => fetch(path, as(cookie))

    it('gates pages by permission, including during SSR', async () => {
      expect((await page('/admin')).status).toBe(401)
      expect((await page('/admin', ada.cookie)).status).toBe(403)
      const ok = await page('/admin', grace.cookie)
      expect(ok.status).toBe(200)
      expect(await ok.text()).toContain('admin-area')
    })

    it('lets a more specific `authenticated: false` rule open a sub-route', async () => {
      const response = await page('/admin/public')
      expect(response.status).toBe(200)
      expect(await response.text()).toContain('admin-public-page')
    })

    it('lets definePageMeta({ authorize }) replace config rules', async () => {
      expect((await page('/meta-override')).status).toBe(200)
      expect((await page('/editor-meta')).status).toBe(401)
      expect((await page('/editor-meta', ada.cookie)).status).toBe(403)
      expect((await page('/editor-meta', grace.cookie)).status).toBe(200)
    })

    it('gates the API by permission (auth\'s server middleware)', async () => {
      await expect($fetch('/api/admin/stats')).rejects.toMatchObject({ statusCode: 401 })
      await expect($fetch('/api/admin/stats', as(ada.cookie))).rejects.toMatchObject({ statusCode: 403 })
      await expect($fetch('/api/admin/stats', as(grace.cookie))).resolves.toEqual({ secret: 42 })
      await expect($fetch('/api/members')).rejects.toMatchObject({ statusCode: 401 })
      await expect($fetch('/api/members', as(ada.cookie))).resolves.toEqual({ members: true })
    })
  })

  describe('<Can> / <Cannot>', () => {
    it('renders from the access fetched during SSR, with shared policies on records', async () => {
      const guest = await $fetch<string>('/')
      expect(guest).toContain('cannot-write')
      expect(guest).not.toContain('can-read-own')
      expect(guest).toContain('not-a-member')

      const user = await $fetch<string>('/', as(ada.cookie))
      expect(user).toContain('cannot-write')
      // `shared/policies.ts`: reports are readable by their owner only.
      expect(user).toContain('can-read-own')
      expect(user).not.toContain('can-read-other')

      expect(await $fetch<string>('/', as(grace.cookie))).toContain('can-write')
    })
  })

  describe('widgets and tabs', () => {
    it('hides those whose permission the viewer lacks, after bumping the access version', async () => {
      const user = await $fetch<string>('/widgets', as(ada.cookie))
      expect(user).toContain('widget:open-widget')
      expect(user).toContain('tab:open-tab')
      expect(user).not.toContain('widget:writer-widget')
      expect(user).not.toContain('tab:writer-tab')
      // `refresh()` bumps `useState('access:version')`, which menus, widgets and tabs are keyed on.
      expect(user).toMatch(/access-version:[1-9]/)

      const admin = await $fetch<string>('/widgets', as(grace.cookie))
      expect(admin).toContain('widget:writer-widget')
      expect(admin).toContain('tab:writer-tab')
    })
  })

  describe('roles admin API', () => {
    it('is for staff holding roles:read only', async () => {
      for (const route of [authorizationApi.admin.roles, authorizationApi.admin.matrix, authorizationApi.admin.role('user'), authorizationApi.admin.roleUsers('admin'), authorizationApi.admin.userRoles(ada.id)]) {
        await expectError(await fetch(route), 401, 'unauthorized')
        await expectError(await fetch(route, as(ada.cookie)), 403, 'forbidden')
        expect((await fetch(route, as(grace.cookie))).status, route).toBe(200)
      }
    })

    it('lists the configured roles and how each is held', async () => {
      const roles = await $fetch<AuthorizationRoleSummaryDto[]>(authorizationApi.admin.roles, as(grace.cookie))
      const byName = Object.fromEntries(roles.map(role => [role.name, role]))
      expect(Object.keys(byName).sort()).toEqual(['admin', 'editor', 'member', 'user', 'writer'])
      expect(byName.admin).toMatchObject({ label: 'Admin', assignable: true, default: false, auto: false })
      expect(byName.user).toMatchObject({ default: true, assignable: false, userCount: 0 })
      expect(byName.member).toMatchObject({ auto: true, assignable: false, requirements: ['verified'] })
      // Held permissions, as the role detail lists them: the 4 granted or inherited plus the 2 implicit ones.
      expect(byName.editor).toMatchObject({ inherit: ['user'], inherited: ['user'], permissionCount: 6 })
      expect(byName.admin!.userCount).toBeGreaterThanOrEqual(1)
    })

    it('says why a role holds each permission, and 404s an unknown role', async () => {
      const editor = await $fetch<AuthorizationRoleDto>(authorizationApi.admin.role('editor'), as(grace.cookie))
      const grant = (name: string) => editor.permissions.find(permission => permission.name === name)?.grant
      expect(grant('reports:write')).toEqual({ via: 'granted', by: 'reports:write' })
      expect(grant('reports:read')).toEqual({ via: 'inherited', from: 'user', by: 'reports:read' })
      expect(grant('admin:access')).toBeNull()
      expect(editor.permissions.find(permission => permission.name === 'roles:assign')).toMatchObject({ sessionOnly: true })

      await expectError(await fetch(authorizationApi.admin.role('nope'), as(grace.cookie)), 404, 'not_found')
      await expectError(await fetch(authorizationApi.admin.roleUsers('nope'), as(grace.cookie)), 404, 'not_found')
    })

    it('serves the role matrix with the module behind each permission and role', async () => {
      const matrix = await $fetch<AuthorizationRoleMatrixDto>(authorizationApi.admin.matrix, as(grace.cookie))
      expect(matrix.roles.map(role => role.name).sort()).toEqual(['admin', 'editor', 'member', 'user', 'writer'])
      // Host roles and host permissions have no module ("App" in the admin).
      expect(matrix.roles.every(role => role.from === null)).toBe(true)
      const permission = (name: string) => matrix.permissions.find(row => row.name === name)
      expect(permission('reports:read')).toMatchObject({ from: null })
      expect(permission('roles:read')).toMatchObject({ from: 'authorization' })
      expect(permission('roles:assign')).toMatchObject({ sessionOnly: true })
      expect(matrix.cells.editor!['reports:read']).toEqual({ via: 'inherited', from: 'user', by: 'reports:read' })
      expect(matrix.cells.admin!['reports:write']).toEqual({ via: 'granted', by: '*' })
      expect(matrix.cells.writer).not.toHaveProperty('admin:access')
    })

    it('refuses the matrix to a token without roles:read (403 insufficient_scope)', async () => {
      const created = await fetch(authApi.me.tokens, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cookie': grace.cookie },
        body: JSON.stringify({ name: 'reports', scopes: ['reports:read'] }),
      })
      expect(created.status, await created.clone().text()).toBe(201)
      const { token } = await created.json() as { token: string }
      await expectError(await fetch(authorizationApi.admin.matrix, { headers: { authorization: `Bearer ${token}` } }), 403, 'insufficient_scope')
    })

    it('lists the users a role is assigned to', async () => {
      const page = await $fetch<AuthorizationRoleUsersPageDto>(authorizationApi.admin.roleUsers('admin'), { ...as(grace.cookie), query: { pageSize: 1 } })
      expect(page).toMatchObject({ total: 1, page: 1, pageSize: 1 })
      expect(page.items[0]).toMatchObject({ email: 'grace@example.com', source: 'manual' })
      expect(Object.keys(page.items[0]!).sort()).toEqual(['assignedAt', 'email', 'id', 'name', 'source'])
    })
  })

  describe('role assignment', () => {
    let edith: { cookie: string, id: number }

    it('lets an admin assign and remove roles', async () => {
      edith = await register('Edith', 'edith@example.com')
      const response = await putRoles(grace.cookie, edith.id, ['editor'])
      expect(response.status, await response.clone().text()).toBe(200)
      const roles = await response.json() as AuthorizationUserRolesDto
      expect(roles.assigned).toEqual([expect.objectContaining({ role: 'editor', source: 'manual', grantedBy: grace.id, known: true })])
      expect(roles.effective).toEqual(['editor', 'user'])
      expect(roles.permissions).toEqual(expect.arrayContaining(['reports:write', 'roles:assign']))
      expect((await access(edith.cookie)).permissions).toContain('reports:write')
    })

    it('registers the `role` grant kind: it matches effective roles and lists assigned holders', async () => {
      const evaluate = (cookie: string | undefined, grants: unknown[]) =>
        $fetch<{ matches: boolean, members: string[] }>('/api/test/grants', { method: 'POST', ...as(cookie), body: { grants } })
      const editors = [{ kind: 'role', role: 'editor' }]
      expect(await evaluate(edith.cookie, editors)).toMatchObject({ matches: true })
      expect((await evaluate(ada.cookie, editors)).matches).toBe(false)
      expect((await evaluate(undefined, editors)).matches).toBe(false)
      expect((await evaluate(undefined, editors)).members).toContain(String(edith.id))
      expect((await evaluate(undefined, editors)).members).not.toContain(String(ada.id))
      // `user` is a default role: everyone matches, but only stored rows (here `editor`, which inherits it) are listed.
      const users = await evaluate(ada.cookie, [{ kind: 'role', role: 'user' }])
      expect(users.matches).toBe(true)
      expect(users.members).toContain(String(edith.id))
      expect(users.members).not.toContain(String(ada.id))
      // An invalid `role` grant, and a kind nobody registers, admit nobody.
      expect((await evaluate(edith.cookie, [{ kind: 'role', roles: ['editor'] }, { kind: 'team', teamId: 't' }])).matches).toBe(false)
    })

    it('matches a user given only by id with the whole user, so an email-allowlisted admin is an admin', async () => {
      const allowlisted = await register('Alan', 'allowlisted@example.com')
      const byId = (userId: number, grants: unknown[]) =>
        $fetch<{ matches: boolean }>('/api/test/grants-by-id', { method: 'POST', body: { userId, grants } })
      const admins = [{ kind: 'role', role: 'admin' }]
      // The allowlist hook reads the email, which a bare `{ id }` does not carry.
      expect(await byId(allowlisted.id, admins)).toEqual({ matches: true })
      expect(await byId(ada.id, admins)).toEqual({ matches: false })
      expect(await byId(edith.id, [{ kind: 'role', role: 'editor' }])).toEqual({ matches: true })
      expect(await byId(999_999, admins)).toEqual({ matches: false })
    })

    it('refuses to store a `role` grant naming a role that is not configured, unless it was stored already', async () => {
      const validate = (grants: unknown[], stored?: unknown[]) =>
        fetch('/api/test/grants-validate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grants, stored }) })
      expect(await (await validate([{ kind: 'role', role: 'editor' }])).json()).toEqual([{ kind: 'role', role: 'editor' }])
      const typo = JSON.parse(await expectError(await validate([{ kind: 'role', role: 'editor' }, { kind: 'role', role: 'admn' }]), 400, 'validation_failed'))
      expect(typo.data.issues).toEqual([{ path: ['grants', 1], message: '"admn" is not a role.' }])
      // A role removed from the config after the record was saved: the record can still be edited.
      expect((await validate([{ kind: 'role', role: 'gone' }], [{ kind: 'role', role: 'gone' }])).status).toBe(200)
    })

    it('lists role holders for auth\'s `listRoleHolders`, inheritance included', async () => {
      const holders = async (roles: string[], limit?: number) =>
        (await $fetch<{ holders: number[] }>('/api/test/role-holders', { method: 'POST', body: { roles, limit } })).holders
      expect(await holders(['editor'])).toContain(edith.id)
      expect(await holders(['editor'])).not.toContain(ada.id)
      // `editor` inherits `user`: stored editors hold it. Ada only holds `user` as a default role, which is never stored.
      expect(await holders(['user'])).toContain(edith.id)
      expect(await holders(['user'])).not.toContain(ada.id)
      expect(await holders(['writer'])).not.toContain(edith.id)
      expect((await holders(['user', 'admin'], 1)).length).toBe(1)
      // Ordered by user id: a list cut at the limit is always the lowest ids.
      const all = await holders(['user', 'admin'])
      expect(all).toEqual([...all].sort((a, b) => a - b))
      expect(await holders(['user', 'admin'], 1)).toEqual(all.slice(0, 1))
      expect(await holders([])).toEqual([])
    })

    it('reads the stored roles of many users in one chunked query, and primes role holders with it', async () => {
      // More ids than D1 binds in one query (100): the read is cut in chunks.
      const userIds = [...Array.from({ length: 250 }, (_, index) => 10_000 + index), edith.id, ada.id]
      const result = await $fetch<{ roles: Record<string, string[]>, holders: number[], primed: number[] }>('/api/test/roles-of', {
        method: 'POST',
        body: { userIds, roles: ['editor'] },
      })
      expect(result.roles[String(edith.id)]).toContain('editor')
      expect(result.roles[String(ada.id)]).toBeUndefined()
      expect(result.roles['10000']).toBeUndefined()
      expect(result.holders).toContain(edith.id)
      expect(result.primed).toContain(edith.id)
    })

    it('only lets staff assign roles strictly below their own (403)', async () => {
      const mine = await $fetch<AuthorizationUserRolesDto>(authorizationApi.admin.userRoles(ada.id), as(edith.cookie))
      expect(mine.assignable).toEqual(['writer'])
      await expectError(await putRoles(edith.cookie, ada.id, ['admin']), 403, 'forbidden')
      await expectError(await putRoles(edith.cookie, grace.id, []), 403, 'forbidden')
      // A peer: an editor can neither give nor take away `editor`.
      const peer = await expectError(await putRoles(edith.cookie, ada.id, ['editor']), 403, 'role_not_below')
      expect(JSON.parse(peer)).toMatchObject({ data: { role: 'editor' } })
      expect((await putRoles(edith.cookie, ada.id, ['writer'])).status).toBe(200)
      expect((await putRoles(edith.cookie, ada.id, [])).status).toBe(200)
      // Users without `roles:assign` cannot assign at all.
      await expectError(await putRoles(ada.cookie, ada.id, ['editor']), 403, 'forbidden')
    })

    it('lets an admin (every permission) assign and remove admin', async () => {
      const ida = await register('Ida', 'ida@example.com')
      expect((await putRoles(grace.cookie, ida.id, ['admin'])).status).toBe(200)
      expect((await access(ida.cookie)).roles).toContain('admin')
      expect((await putRoles(grace.cookie, ida.id, [])).status).toBe(200)
    })

    it('answers 409 role_not_assignable for default and auto roles, 400 for unknown ones', async () => {
      await expectError(await putRoles(grace.cookie, ada.id, ['member']), 409, 'role_not_assignable')
      await expectError(await putRoles(grace.cookie, ada.id, ['user']), 409, 'role_not_assignable')
      await expectError(await putRoles(grace.cookie, ada.id, ['ghost']), 400, 'unknown_role')
      await expectError(await putRoles(grace.cookie, 999_999, []), 404, 'not_found')
    })

    it('is session only: a bearer token cannot assign roles', async () => {
      const created = await fetch(authApi.me.tokens, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cookie': grace.cookie },
        body: JSON.stringify({ name: 'roles', scopes: ['*'] }),
      })
      expect(created.status, await created.clone().text()).toBe(201)
      const { token } = await created.json() as { token: string }
      const response = await fetch(authorizationApi.admin.userRoles(ada.id), {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'authorization': `Bearer ${token}` },
        body: JSON.stringify({ roles: ['editor'] }),
      })
      expect(response.status).toBe(403)
    })
  })

  describe('single sign-on rows (role provider `setRoles`)', () => {
    it('replaces only rows of its own source', async () => {
      const mo = await register('Mo', 'mo@example.com')
      expect((await putRoles(grace.cookie, mo.id, ['editor'])).status).toBe(200)

      await seedRoles('mo@example.com', ['editor', 'admin'], 'sso')
      let roles = await $fetch<AuthorizationUserRolesDto>(authorizationApi.admin.userRoles(mo.id), as(grace.cookie))
      expect(roles.assigned.map(row => [row.role, row.source]).sort()).toEqual([['admin', 'sso'], ['editor', 'manual']])

      // Staff edits leave single sign-on rows alone...
      roles = await (await putRoles(grace.cookie, mo.id, [])).json() as AuthorizationUserRolesDto
      expect(roles.assigned.map(row => [row.role, row.source])).toEqual([['admin', 'sso']])

      // ...and single sign-on leaves the manual ones alone.
      expect((await putRoles(grace.cookie, mo.id, ['editor'])).status).toBe(200)
      await seedRoles('mo@example.com', [], 'sso')
      roles = await $fetch<AuthorizationUserRolesDto>(authorizationApi.admin.userRoles(mo.id), as(grace.cookie))
      expect(roles.assigned.map(row => [row.role, row.source])).toEqual([['editor', 'manual']])
    })
  })

  describe('the users.role migration', () => {
    it('copies users.role once, and a removed role never comes back', async () => {
      const linus = await register('Linus', 'linus@example.com')
      await $fetch('/api/test/legacy-role', { method: 'POST', body: { email: 'linus@example.com', role: 'editor' } })
      await $fetch('/api/test/legacy-role', { method: 'POST', body: { email: 'ada@example.com', role: 'retired' } })
      // The first request already ran it (marker set): nothing is read again.
      expect(await $fetch('/api/test/role-migration', { method: 'POST', body: {} })).toMatchObject({ skipped: true, copied: 0 })

      // As on a database that still holds `users.role`: the copy runs, keeps unknown roles and reports them.
      const result = await $fetch<{ skipped: boolean, copied: number, unknown: string[] }>('/api/test/role-migration', { method: 'POST', body: { reset: true } })
      expect(result).toMatchObject({ skipped: false, unknown: ['retired'] })
      expect(result.copied).toBeGreaterThanOrEqual(2)

      let roles = await $fetch<AuthorizationUserRolesDto>(authorizationApi.admin.userRoles(linus.id), as(grace.cookie))
      expect(roles.assigned).toEqual([expect.objectContaining({ role: 'editor', source: 'migrated', known: true })])
      expect(roles.effective).toContain('editor')
      const adas = await $fetch<AuthorizationUserRolesDto>(authorizationApi.admin.userRoles(ada.id), as(grace.cookie))
      expect(adas.assigned).toEqual([expect.objectContaining({ role: 'retired', known: false })])
      expect(adas.effective).toEqual(['user'])

      expect((await putRoles(grace.cookie, linus.id, [])).status).toBe(200)
      expect(await $fetch('/api/test/role-migration', { method: 'POST', body: {} })).toMatchObject({ skipped: true })
      roles = await $fetch<AuthorizationUserRolesDto>(authorizationApi.admin.userRoles(linus.id), as(grace.cookie))
      expect(roles.assigned).toEqual([])
      expect((await access(linus.cookie)).roles).toEqual(['user'])
    })
  })

  // users, auth and authorization seeds end to end, through the dev server's Nitro tasks.
  describe('seed', () => {
    const runTask = (name: string, payload: Record<string, unknown> = {}) =>
      $fetch(`/_nitro/tasks/${name}`, { method: 'POST', body: { payload } })
    const login = (email: string, password: string) => fetch(authApi.login, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })

    it('seeds people who sign in with the password derived from the app secret, the admin persona with its role and seed:run', async () => {
      await runTask('db:seed', { now: '2027-01-01' })
      // No FRIGEAR_SEED_PASSWORD: the fallback derived from the fixture's app secret.
      const password = createHmac('sha256', 'a-test-only-app-secret-at-least-32-characters').update('frigear-seed-password').digest('base64url').slice(0, 20)

      const admin = await login('admin@example.test', password)
      expect(admin.status, await admin.clone().text()).toBe(200)
      const adminCookie = admin.headers.get('set-cookie')!
      const adminAccess = await access(adminCookie)
      expect(adminAccess.roles).toEqual(expect.arrayContaining(['admin', 'user']))
      expect(adminAccess.permissions).toContain('seed:run')
      const adminRoles = await $fetch<AuthorizationUserRolesDto>(authorizationApi.admin.userRoles(900_000_000), as(adminCookie))
      expect(adminRoles.assigned).toEqual([expect.objectContaining({ role: 'admin', source: 'manual' })])

      const member = await login('member@example.test', password)
      expect(member.status).toBe(200)
      const memberAccess = await access(member.headers.get('set-cookie')!)
      expect(memberAccess.roles).toEqual(['user'])
      expect(memberAccess.permissions).not.toContain('seed:run')

      // Removing the demo data removes the logins and their roles.
      const removed = await runTask('db:seed:reset') as { result: Array<{ table: string, deleted: number }> }
      expect(removed.result).toEqual(expect.arrayContaining([
        { table: 'authorization_user_roles', deleted: 1 },
        { table: 'users', deleted: 14 },
      ]))
      expect((await login('admin@example.test', password)).status).toBe(401)
    })
  })
})
