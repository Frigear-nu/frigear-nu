import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { apiClient, expectApiError } from '@frigear-nu/module-kit/testing'
import { authApi } from '@frigear-nu/auth/api'
import { auditAccess } from '../src/runtime/access'
import { auditApi } from '../src/runtime/utils/api'
import type { AuditEntryDto } from '../src/types'

type Page<T> = { items: T[], total: number, page: number, pageSize: number }

let counter = 0

async function registerUser(name: string, domain = 'example.com') {
  const email = `${name.toLowerCase()}${++counter}@${domain}`
  const response = await fetch(authApi.register, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, email, password: 'supersecret123' }),
  })
  expect(response.status, await response.clone().text()).toBeLessThan(300)
  const cookie = response.headers.get('set-cookie')!
  const session = await $fetch<{ user: { id: number } }>('/api/_auth/session', { headers: { cookie } })
  return { cookie, name, id: String(session.user.id) }
}
type Session = Awaited<ReturnType<typeof registerUser>>

/** An API token of the signed-in user with these scopes. */
async function createToken(cookie: string, scopes: string[]): Promise<string> {
  const created = await apiClient({ cookie }).json<{ token: string }>('POST', authApi.me.tokens, { name: 'test', scopes })
  return created.token
}

const as = (session?: Session) => apiClient({ cookie: session?.cookie })
const bearer = (token: string) => apiClient({ bearer: token })
const list = (session: Session, params: Record<string, string | number> = {}) => {
  const search = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)])).toString()
  return as(session).json<Page<AuditEntryDto>>('GET', search ? `${auditApi.admin.list}?${search}` : auditApi.admin.list)
}

describe('audit log (database-backed)', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/database', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/database/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({ rootDir, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

  let admin: Session
  let auditor: Session
  let wild: Session
  let member: Session

  beforeAll(async () => {
    admin = await registerUser('Admin', 'admin.test')
    auditor = await registerUser('Auditor', 'auditor.test')
    wild = await registerUser('Wild', 'wild.test')
    member = await registerUser('Member')
  })

  describe('recording', () => {
    it('takes the actor and the credential from the request, and calls the hook', async () => {
      const entry = await as(member).json<AuditEntryDto>('POST', '/api/test/record', { action: 'testing.thing.changed', target: { type: 'thing', id: 'thg_1' }, data: { field: 'name' } })
      expect(entry).toMatchObject({ action: 'testing.thing.changed', kind: 'change', module: 'testing', actorId: member.id, credential: 'session', targetType: 'thing', targetId: 'thg_1', data: { field: 'name' } })
      expect(entry.id).toMatch(/^aud_[0-9a-f]{32}$/)
      expect(Date.parse(entry.createdAt)).not.toBeNaN()

      const anonymous = await apiClient().json<AuditEntryDto>('POST', '/api/test/record', { action: 'testing.page.reached', kind: 'access' })
      expect(anonymous).toMatchObject({ actorId: null, credential: 'anonymous' })

      expect(await $fetch<string[]>('/api/test/recorded')).toEqual(expect.arrayContaining(['testing.thing.changed', 'testing.page.reached']))
    })

    it('records a token caller as a token, and downloads alike', async () => {
      const token = await createToken(admin.cookie, [auditAccess.permissions.pii])
      const entry = await bearer(token).json<AuditEntryDto>('POST', '/api/test/record', {
        action: 'testing.members.exported',
        download: { format: 'csv', rowCount: 12, filters: { plan: 'member' } },
      })
      expect(entry).toMatchObject({ kind: 'download', actorId: admin.id, credential: 'token', data: { format: 'csv', rowCount: 12, filters: { plan: 'member' } } })
    })
  })

  describe('access', () => {
    it('lets a cookie admin read the log, with the actors\' names', async () => {
      const page = await list(admin, { action: 'testing.thing.changed' })
      expect(page.total).toBeGreaterThan(0)
      expect(page.items[0]).toMatchObject({ actorId: member.id, actor: { id: Number(member.id), name: 'Member' } })
      expect(await as(auditor).json<Page<AuditEntryDto>>('GET', auditApi.admin.list)).toMatchObject({ page: 1, pageSize: 50 })
    })

    it('refuses everyone else, `*` included', async () => {
      await expectApiError(apiClient().fetch('GET', auditApi.admin.list), 401)
      await expectApiError(as(member).fetch('GET', auditApi.admin.list), 403, 'forbidden')
      // A role holding `*` never reaches the sensitive `audit:pii`.
      await expectApiError(as(wild).fetch('GET', auditApi.admin.list), 403, 'forbidden')
      await expectApiError(as(wild).fetch('GET', auditApi.admin.export), 403, 'forbidden')
    })

    it('takes a token with `audit:pii`, not one without it, and not a `*` token', async () => {
      const allowed = await createToken(admin.cookie, [auditAccess.permissions.pii])
      expect((await bearer(allowed).json<Page<AuditEntryDto>>('GET', auditApi.admin.list)).total).toBeGreaterThan(0)

      const exportOnly = await createToken(admin.cookie, [auditAccess.permissions['audit-export:pii']])
      await expectApiError(bearer(exportOnly).fetch('GET', auditApi.admin.list), 403, 'insufficient_scope')

      const everything = await createToken(admin.cookie, ['*'])
      await expectApiError(bearer(everything).fetch('GET', auditApi.admin.list), 403, 'insufficient_scope')
      await expectApiError(bearer(everything).fetch('GET', auditApi.admin.export), 403, 'insufficient_scope')
    })
  })

  describe('filters and pages', () => {
    // Five changes by the admin and one download by the auditor, written once by the first test that needs them.
    let seeded: Promise<void> | undefined
    const seed = () => (seeded ??= (async () => {
      for (let index = 0; index < 5; index++) {
        await as(admin).json('POST', '/api/test/record', { action: 'filters.item.changed', module: 'filters', target: { type: 'item', id: `itm_${index}` } })
      }
      await as(auditor).json('POST', '/api/test/record', { action: 'filters.items.exported', module: 'filters', download: { format: 'csv', rowCount: 5 } })
    })())

    it('filters by module, kind, action, actor and search', async () => {
      await seed()
      expect((await list(admin, { module: 'filters' })).total).toBe(6)
      const downloads = await list(admin, { module: 'filters', kind: 'download' })
      expect(downloads.items.map(entry => entry.action)).toEqual(['filters.items.exported'])
      expect((await list(admin, { action: 'filters.item.changed' })).total).toBe(5)
      expect((await list(admin, { module: 'filters', actorId: auditor.id })).total).toBe(1)
      expect((await list(admin, { module: 'filters', q: 'itm_3' })).items.map(entry => entry.targetId)).toEqual(['itm_3'])
      expect((await list(admin, { module: 'filters', q: 'items.exp' })).total).toBe(1)
      await expectApiError(as(admin).fetch('GET', `${auditApi.admin.list}?kind=nope`), 400)
    })

    it('filters by date', async () => {
      await seed()
      const today = new Date().toISOString().slice(0, 10)
      expect((await list(admin, { module: 'filters', from: today })).total).toBe(6)
      expect((await list(admin, { module: 'filters', to: today })).total).toBe(6)
      expect((await list(admin, { module: 'filters', from: '2999-01-01' })).total).toBe(0)
      expect((await list(admin, { module: 'filters', to: '2000-01-01' })).total).toBe(0)
      await expectApiError(as(admin).fetch('GET', `${auditApi.admin.list}?from=yesterday`), 400)
    })

    it('pages newest first', async () => {
      await seed()
      const first = await list(admin, { module: 'filters', pageSize: 4 })
      const second = await list(admin, { module: 'filters', pageSize: 4, page: 2 })
      expect(first).toMatchObject({ total: 6, page: 1, pageSize: 4 })
      expect(first.items).toHaveLength(4)
      expect(second.items).toHaveLength(2)
      const all = [...first.items, ...second.items]
      expect(new Set(all.map(entry => entry.id)).size).toBe(6)
      const times = all.map(entry => Date.parse(entry.createdAt))
      expect(times).toEqual([...times].sort((a, b) => b - a))
    })

    it('lists the modules that recorded entries', async () => {
      await seed()
      expect(await as(admin).json<string[]>('GET', auditApi.admin.modules)).toEqual(expect.arrayContaining(['filters', 'testing']))
    })
  })

  describe('export', () => {
    it('downloads what the filters match as CSV and records the export', async () => {
      await as(admin).json('POST', '/api/test/record', { action: 'export.cell.changed', module: 'export', target: { type: 'cell', id: '=HYPERLINK("x")' } })
      const response = await as(admin).fetch('GET', `${auditApi.admin.export}?module=export&q=cell`)
      expect(response.status, await response.clone().text()).toBe(200)
      expect(response.headers.get('content-type')).toMatch(/^text\/csv/)
      expect(response.headers.get('content-disposition')).toBe('attachment; filename="audit-log.csv"')
      expect(response.headers.get('cache-control')).toBe('no-store')
      const bytes = new Uint8Array(await response.arrayBuffer())
      expect([...bytes.slice(0, 3)]).toEqual([0xEF, 0xBB, 0xBF])
      const lines = new TextDecoder().decode(bytes.slice(3)).split('\r\n')
      expect(lines[0]).toBe('Time,Action,Kind,Module,Actor ID,Actor,Credential,Target type,Target ID,Data')
      expect(lines).toHaveLength(3)
      expect(lines[1]).toContain(`export.cell.changed,change,export,${admin.id},Admin,session,cell,"'=HYPERLINK(""x"")"`)
      expect(lines[2]).toBe('')

      const exported = await list(admin, { action: 'audit.exported' })
      expect(exported.total).toBe(1)
      expect(exported.items[0]).toMatchObject({
        kind: 'download',
        module: 'audit-log',
        actorId: admin.id,
        data: { format: 'csv', rowCount: 1, filters: { module: 'export', searched: true } },
      })
      expect(JSON.stringify(exported.items[0]!.data)).not.toContain('cell')
    })

    it('needs `audit-export:pii`', async () => {
      await expectApiError(as(auditor).fetch('GET', auditApi.admin.export), 403, 'forbidden')
      const token = await createToken(admin.cookie, [auditAccess.permissions['audit-export:pii']])
      expect((await bearer(token).fetch('GET', auditApi.admin.export)).status).toBe(200)
    })
  })

  describe('retention', () => {
    it('prunes entries older than `retentionDays`, and records the prune', async () => {
      const old = await $fetch<{ id: string }>('/api/test/seed', { method: 'POST', body: { action: 'retention.old.thing', module: 'retention', createdAt: new Date(Date.now() - 40 * 86_400_000).toISOString() } })
      await $fetch('/api/test/seed', { method: 'POST', body: { action: 'retention.new.thing', module: 'retention', createdAt: new Date(Date.now() - 5 * 86_400_000).toISOString() } })
      expect((await list(admin, { module: 'retention' })).total).toBe(2)

      const run = await $fetch<{ result: { deleted: number } }>('/api/test/prune', { method: 'POST', body: {} })
      expect(run.result.deleted).toBeGreaterThanOrEqual(1)
      const left = await list(admin, { module: 'retention' })
      expect(left.items.map(entry => entry.action)).toEqual(['retention.new.thing'])
      expect(left.items.map(entry => entry.id)).not.toContain(old.id)

      const pruned = await list(admin, { action: 'audit.pruned' })
      expect(pruned.items[0]).toMatchObject({ actorId: null, credential: 'system', module: 'audit-log', data: { count: run.result.deleted, days: 30 } })

      // Nothing older left: a second run removes nothing and records nothing.
      expect((await $fetch<{ result: { deleted: number } }>('/api/test/prune', { method: 'POST', body: {} })).result.deleted).toBe(0)
      expect((await list(admin, { action: 'audit.pruned' })).total).toBe(1)
    })
  })
})
