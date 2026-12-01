import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, describe, expect, it } from 'vitest'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { apiClient, expectApiError } from '@frigear-nu/module-kit/testing'
import type { ApiMethod } from '@frigear-nu/module-kit/testing'
import { authApi } from '@frigear-nu/auth/api'
import { documentsApi } from '../src/runtime/utils/api'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely typed JSON responses
type Json = Record<string, any>

const PUBLIC = [{ kind: 'public' }]
const SIGNED_IN = [{ kind: 'signed-in' }]
const CREW = [{ kind: 'role', role: 'crew' }]
const MEMBERS = [{ kind: 'plan', plans: ['member'] }]

const PDF = (text = 'x') => new TextEncoder().encode(`%PDF-1.7\n${text}\n%%EOF\n`)
let counter = 0

const json = (cookie: string | undefined, method: ApiMethod, path: string, body?: unknown) => apiClient({ cookie }).fetch(method, path, body)
const ok = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBeLessThan(300)
  return response.status === 204 ? null : response.json() as Promise<Json>
}

async function registerUser(name: string, email: string) {
  const response = await fetch(authApi.register, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, email, password: 'supersecret123' }),
  })
  expect(response.status, await response.clone().text()).toBeLessThan(300)
  const body = await response.json() as { id: number | string }
  return { cookie: response.headers.get('set-cookie')!, id: String(body.id) }
}
type Session = Awaited<ReturnType<typeof registerUser>>

/** A multipart upload as `cookie` (or anonymously): a `file` part, and the `meta` part when given. */
function upload(cookie: string | undefined, method: 'POST' | 'PUT', path: string, file: { name: string, bytes: Uint8Array }, meta?: Json) {
  const body = new FormData()
  body.append('file', new Blob([file.bytes]), file.name)
  if (meta) body.append('meta', JSON.stringify(meta))
  return fetch(path, { method, headers: cookie ? { cookie } : {}, body })
}

describe('documents (database-backed)', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/database', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/database/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({ rootDir, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

  let staff: Session
  const asStaff = async () => (staff ??= await registerUser('Staff', 'staff@staff.test'))
  const member = () => registerUser('Member', `member${++counter}@example.com`)
  const crew = () => registerUser('Crew', `crew${++counter}@crew.test`)

  async function folder(fields: Json = {}): Promise<Json> {
    await asStaff()
    return (await ok(await json(staff.cookie, 'POST', documentsApi.admin.folders, { title: { en: `Folder ${++counter}`, da: `Mappe ${counter}` }, ...fields })))!
  }

  async function file(meta: Json = {}, name = `file-${++counter}.pdf`): Promise<Json> {
    await asStaff()
    return (await ok(await upload(staff.cookie, 'POST', documentsApi.admin.files, { name, bytes: PDF(name) }, meta)))!
  }

  const browse = async (cookie: string | undefined, parent?: string) =>
    (await ok(await json(cookie, 'GET', parent ? `${documentsApi.browse}?parent=${encodeURIComponent(parent)}` : documentsApi.browse)))!
  const ids = (items: Json[]) => items.map(item => item.id)
  const download = (cookie: string | undefined, id: string) => fetch(documentsApi.download(id), { headers: cookie ? { cookie } : {} })

  describe('staff', () => {
    it('needs documents:manage for the admin routes', async () => {
      await expectApiError(json(undefined, 'GET', documentsApi.admin.list), 401)
      const someone = await member()
      await expectApiError(json(someone.cookie, 'GET', documentsApi.admin.list), 403)
      await expectApiError(json(someone.cookie, 'POST', documentsApi.admin.folders, { title: 'Nope' }), 403)
      await expectApiError(upload(someone.cookie, 'POST', documentsApi.admin.files, { name: 'a.pdf', bytes: PDF() }), 403)
    })

    it('creates folders and uploads files that inherit their folder', async () => {
      const crewFolder = await folder({ grants: CREW })
      expect(crewFolder).toMatchObject({ kind: 'folder', parentId: null, grants: CREW, effectiveGrants: CREW, public: false })

      const inside = await file({ parentId: crewFolder.id })
      expect(inside).toMatchObject({ kind: 'file', parentId: crewFolder.id, grants: null, effectiveGrants: CREW, contentType: 'application/pdf' })
      expect(inside.title).toBe(inside.filename.replace(/\.pdf$/, ''))
      expect(inside).not.toHaveProperty('pathname')

      // A new document at the top level without a list is for managers only.
      const top = await file()
      expect(top).toMatchObject({ grants: [], effectiveGrants: [], public: false })

      const list = (await ok(await json(staff.cookie, 'GET', documentsApi.admin.list))) as unknown as Json[]
      expect(ids(list)).toEqual(expect.arrayContaining([crewFolder.id, inside.id, top.id]))
    })

    it('types uploads by their bytes and refuses what does not match or is too large', async () => {
      await asStaff()
      await expectApiError(upload(staff.cookie, 'POST', documentsApi.admin.files, { name: 'fake.pdf', bytes: new TextEncoder().encode('<script>alert(1)</script>') }), 415, 'unsupported_media_type')
      await expectApiError(upload(staff.cookie, 'POST', documentsApi.admin.files, { name: 'page.html', bytes: new TextEncoder().encode('<html></html>') }), 415, 'unsupported_media_type')
      await expectApiError(upload(staff.cookie, 'POST', documentsApi.admin.files, { name: 'big.pdf', bytes: PDF('x'.repeat(200 * 1024)) }), 413, 'file_too_large')
      await expectApiError(upload(staff.cookie, 'POST', documentsApi.admin.files, { name: 'a.pdf', bytes: PDF() }, { parentId: 'doc_missing' }), 400)
      await expectApiError(upload(staff.cookie, 'POST', documentsApi.admin.files, { name: 'a.pdf', bytes: PDF() }, { grants: [{ kind: 'plan', plans: ['unknown'] }] }), 400)
    })

    it('edits, moves and replaces, and refuses a folder inside itself', async () => {
      const outer = await folder({ grants: SIGNED_IN })
      const inner = await folder({ parentId: outer.id })
      expect(inner).toMatchObject({ grants: null, effectiveGrants: SIGNED_IN })
      await expectApiError(json(staff.cookie, 'PATCH', documentsApi.admin.document(outer.id), { parentId: inner.id }), 400)
      await expectApiError(json(staff.cookie, 'PATCH', documentsApi.admin.document(outer.id), { parentId: outer.id }), 400)

      const doc = await file({ parentId: inner.id, title: { en: 'Guide', da: 'Guide' } })
      const moved = (await ok(await json(staff.cookie, 'PATCH', documentsApi.admin.document(doc.id), { parentId: null, grants: PUBLIC, description: 'Read me' })))!
      expect(moved).toMatchObject({ parentId: null, grants: PUBLIC, public: true, description: 'Read me' })

      const replaced = (await ok(await upload(staff.cookie, 'PUT', documentsApi.admin.file(doc.id), { name: 'notes.txt', bytes: new TextEncoder().encode('Hello') })))!
      expect(replaced).toMatchObject({ id: doc.id, filename: 'notes.txt', contentType: 'text/plain; charset=utf-8', size: 5 })
      const response = await download(undefined, doc.id)
      expect(response.status).toBe(200)
      expect(await response.text()).toBe('Hello')
      await expectApiError(upload(staff.cookie, 'PUT', documentsApi.admin.file(outer.id), { name: 'a.pdf', bytes: PDF() }), 400)
    })

    it('deletes a folder with everything in it', async () => {
      const outer = await folder({ grants: PUBLIC })
      const inner = await folder({ parentId: outer.id })
      const doc = await file({ parentId: inner.id })
      expect((await download(undefined, doc.id)).status).toBe(200)
      await ok(await json(staff.cookie, 'DELETE', documentsApi.admin.document(outer.id)))
      const list = (await ok(await json(staff.cookie, 'GET', documentsApi.admin.list))) as unknown as Json[]
      expect(ids(list)).not.toEqual(expect.arrayContaining([outer.id]))
      expect(ids(list)).not.toContain(inner.id)
      expect(ids(list)).not.toContain(doc.id)
      await expectApiError(download(undefined, doc.id), 404)
      await expectApiError(json(staff.cookie, 'DELETE', documentsApi.admin.document(outer.id)), 404)
    })
  })

  describe('readers', () => {
    it('lets anonymous visitors see and download public documents only', async () => {
      const open = await file({ grants: PUBLIC })
      const signedIn = await file({ grants: SIGNED_IN })
      const top = await browse(undefined)
      expect(ids(top.items)).toContain(open.id)
      expect(ids(top.items)).not.toContain(signedIn.id)
      expect(top.items.find((item: Json) => item.id === open.id)).not.toHaveProperty('grants')

      const response = await download(undefined, open.id)
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('application/pdf')
      expect(response.headers.get('content-disposition')).toContain('attachment;')
      expect(response.headers.get('x-content-type-options')).toBe('nosniff')
      expect(response.headers.get('cache-control')).toContain('public')
      await expectApiError(download(undefined, signedIn.id), 404)
    })

    it('shows `signed-in` documents to every signed-in user, privately cached', async () => {
      const doc = await file({ grants: SIGNED_IN })
      const someone = await member()
      expect(ids((await browse(someone.cookie)).items)).toContain(doc.id)
      const response = await download(someone.cookie, doc.id)
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toContain('private')
    })

    it('shows a role folder and what inherits it to that role only', async () => {
      const crewFolder = await folder({ grants: CREW })
      const inside = await file({ parentId: crewFolder.id })
      const someone = await member()
      const volunteer = await crew()

      expect(ids((await browse(volunteer.cookie)).items)).toContain(crewFolder.id)
      expect(ids((await browse(someone.cookie)).items)).not.toContain(crewFolder.id)

      const opened = await browse(volunteer.cookie, crewFolder.id)
      expect(opened.folder.id).toBe(crewFolder.id)
      expect(ids(opened.breadcrumb)).toEqual([crewFolder.id])
      expect(ids(opened.items)).toEqual([inside.id])
      expect((await download(volunteer.cookie, inside.id)).status).toBe(200)

      // Hidden is the same as missing.
      await expectApiError(json(someone.cookie, 'GET', `${documentsApi.browse}?parent=${crewFolder.id}`), 404)
      await expectApiError(download(someone.cookie, inside.id), 404)
      await expectApiError(json(someone.cookie, 'GET', `${documentsApi.browse}?parent=doc_missing`), 404)
    })

    it('shows plan documents to people with an active subscription on the plan', async () => {
      const doc = await file({ grants: MEMBERS })
      const someone = await member()
      expect(ids((await browse(someone.cookie)).items)).not.toContain(doc.id)
      await ok(await fetch('/api/test/plan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: someone.id, plan: 'member' }) }))
      expect(ids((await browse(someone.cookie)).items)).toContain(doc.id)
      expect((await download(someone.cookie, doc.id)).status).toBe(200)
    })

    it('hides everything below a hidden folder, even public files', async () => {
      const crewFolder = await folder({ grants: CREW })
      const sub = await folder({ parentId: crewFolder.id, grants: PUBLIC })
      const deep = await file({ parentId: sub.id, grants: PUBLIC })
      const someone = await member()
      await expectApiError(download(undefined, deep.id), 404)
      await expectApiError(download(someone.cookie, deep.id), 404)
      await expectApiError(json(someone.cookie, 'GET', `${documentsApi.browse}?parent=${sub.id}`), 404)

      const volunteer = await crew()
      const opened = await browse(volunteer.cookie, sub.id)
      expect(ids(opened.breadcrumb)).toEqual([crewFolder.id, sub.id])
      expect(ids(opened.items)).toEqual([deep.id])
      // Public on its own, but not the whole way: never cached publicly.
      expect((await download(volunteer.cookie, deep.id)).headers.get('cache-control')).toContain('private')
    })

    it('lets a file narrow its folder', async () => {
      const shared = await folder({ grants: SIGNED_IN })
      const narrow = await file({ parentId: shared.id, grants: CREW })
      const wide = await file({ parentId: shared.id })
      const someone = await member()
      const listed = ids((await browse(someone.cookie, shared.id)).items)
      expect(listed).toContain(wide.id)
      expect(listed).not.toContain(narrow.id)
      await expectApiError(download(someone.cookie, narrow.id), 404)
    })

    it('shows managers every document, also those for nobody yet', async () => {
      const hidden = await file({ grants: [] })
      expect(ids((await browse(staff.cookie)).items)).toContain(hidden.id)
      expect((await download(staff.cookie, hidden.id)).status).toBe(200)
      const someone = await member()
      await expectApiError(download(someone.cookie, hidden.id), 404)
    })

    it('reads through a token only with the documents scope', async () => {
      const doc = await file({ grants: SIGNED_IN })
      const someone = await member()
      const token = async (scopes: string[]) => ((await ok(await json(someone.cookie, 'POST', authApi.me.tokens, { name: 'test', scopes })))!).token as string
      const withScope = await token(['documents'])
      const response = await apiClient({ bearer: withScope }).fetch('GET', documentsApi.download(doc.id))
      expect(response.status).toBe(200)
      const without = await token(['profile:read'])
      await expectApiError(apiClient({ bearer: without }).fetch('GET', documentsApi.download(doc.id)), 404)
    })
  })
})
