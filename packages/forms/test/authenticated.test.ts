import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, beforeAll, describe, it, expect } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { apiClient, expectApiError } from '@frigear-nu/module-kit/testing'
import type { ApiMethod } from '@frigear-nu/module-kit/testing'
import { authApi } from '@frigear-nu/auth/api'
import { registerUser } from './helpers'
import type { FormDefinition } from '../src/types'
import { formsApi } from '../src/runtime/utils/api'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loosely typed JSON responses
type Json = Record<string, any>

// The raw response of one call as `cookie` (or anonymous), whatever its status.
const json = (cookie: string | undefined, method: ApiMethod, path: string, body?: unknown) => apiClient({ cookie }).fetch(method, path, body)
const ok = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBeLessThan(300)
  return response.json() as Promise<Json>
}

const stepped: FormDefinition = {
  mode: 'stepped',
  storage: 'db',
  steps: [
    { id: 'who', fields: [
      { key: 'name', type: 'text', required: true },
      { key: 'kind', type: 'radio', required: true, options: [{ value: 'org', label: { en: 'Organisation', da: 'Organisation' } }, { value: 'person', label: 'Person' }] },
    ] },
    { id: 'org', showIf: { field: 'kind', op: 'eq', value: 'org' }, fields: [{ key: 'orgName', type: 'text', required: true }] },
    { id: 'files', fields: [
      { key: 'logo', type: 'file', multiple: true, validation: { maxSize: 1000, accept: ['image/*', 'text/plain'] } },
      { key: 'terms', type: 'checkbox', required: true },
    ] },
  ],
}

let counter = 0
const slug = (prefix: string) => `${prefix.toLowerCase().replaceAll(' ', '-')}-${++counter}`

async function mcpRpc(bearer: string, method: string, params: Json = {}) {
  const response = await fetch('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', 'authorization': `Bearer ${bearer}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const text = await response.text()
  const payload = text.trimStart().startsWith('{') ? text : text.split('\n').find(line => line.startsWith('data:'))?.slice(5) ?? '{}'
  return JSON.parse(payload) as { result?: Json, error?: Json }
}

const mcpNames = async (bearer: string) => ((await mcpRpc(bearer, 'tools/list')).result?.tools ?? []).map((tool: { name: string }) => tool.name).sort() as string[]
const mcpCall = (bearer: string, name: string, args: Json = {}) => mcpRpc(bearer, 'tools/call', { name, arguments: args })
const mcpText = (response: { result?: Json, error?: Json }) => JSON.stringify(response)

async function scopesFor(cookie: string) {
  const response = await fetch(authApi.scopes, { headers: { cookie } })
  expect(response.status).toBe(200)
  return (await response.json() as Array<{ name: string }>).map(scope => scope.name)
}

async function tokenStatus(cookie: string, scopes: string[]) {
  const response = await fetch(authApi.me.tokens, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'probe', scopes }),
  })
  return response.status
}

async function mcpToken(cookie: string, scopes: string[]) {
  const response = await fetch(authApi.me.tokens, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'MCP', scopes }),
  })
  expect(response.status, await response.clone().text()).toBeLessThan(300)
  return (await response.json() as { token: string }).token
}

const definition = { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [{ key: 'secret', type: 'text', required: true }] }] }

describe('forms (authenticated, database-backed)', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/authenticated', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/authenticated/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({ rootDir, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

  let staff: { cookie: string }
  let nobody: { cookie: string }
  beforeAll(async () => {
    staff = await registerUser('Staff', 'staff@staff.test')
    nobody = await registerUser('Nobody', 'nobody@example.com')
  })

  const create = async (name: string, definition: FormDefinition, status = 'published') =>
    ok(await json(staff.cookie, 'POST', formsApi.admin.forms, { slug: slug(name), name, status, definition }))
  const submit = (formSlug: string, answers: Json, cookie?: string) =>
    json(cookie, 'POST', formsApi.submit(formSlug), { answers, locale: 'en' })
  const counts = () => $fetch<{ submissions: number, files: number }>('/api/test/counts')

  describe('staff gate', () => {
    it('denies by default: anonymous 401, non-staff 403', async () => {
      expect((await json(undefined, 'GET', formsApi.admin.forms)).status).toBe(401)
      expect((await json(nobody.cookie, 'GET', formsApi.admin.forms)).status).toBe(403)
      expect((await json(nobody.cookie, 'POST', formsApi.admin.import, { forms: [] })).status).toBe(403)
    })

    it('rejects invalid definitions and reserved slugs', async () => {
      const bad = await json(staff.cookie, 'POST', formsApi.admin.forms, {
        slug: 'bad', name: 'Bad', definition: { mode: 'single', storage: 'none', steps: [{ id: 's', fields: [{ key: 'f', type: 'file' }] }] },
      })
      expect(bad.status).toBe(400)
      const reserved = await json(staff.cookie, 'POST', formsApi.admin.forms, {
        slug: 'admin', name: 'Admin', definition: { mode: 'single', steps: [{ id: 's', fields: [] }] },
      })
      expect(reserved.status).toBe(400)
    })
  })

  describe('managed forms (nuxt.config)', () => {
    const find = async (formSlug: string) =>
      (await ok(await json(staff.cookie, 'GET', `${formsApi.admin.forms}?slug=${formSlug}`))).items[0] as Json

    it('syncs them into the database, published unless the config says otherwise', async () => {
      const managed = await find('managed-contact')
      expect(managed).toMatchObject({ name: 'Managed contact', type: 'form', status: 'published', managed: true })
      expect(await find('greeting-template')).toMatchObject({ type: 'template', status: 'published', managed: true })
      expect((await ok(await json(staff.cookie, 'GET', formsApi.admin.form(managed.id)))).managed).toBe(true)
      expect((await ok(await json(undefined, 'GET', formsApi.form('managed-contact')))).name).toBe('Managed contact')
      expect((await json(undefined, 'GET', formsApi.form('greeting-template'))).status).toBe(404)
      expect((await submit('managed-contact', { message: 'hi' })).status).toBe(200)
    })

    it('refuses changes, archiving and its slug with 409 managed_by_config', async () => {
      const managed = await find('managed-contact')
      const client = apiClient({ cookie: staff.cookie })
      await expectApiError(client.fetch('PATCH', formsApi.admin.form(managed.id), { name: 'Renamed' }), 409, 'managed_by_config')
      await expectApiError(client.fetch('PATCH', formsApi.admin.form(managed.id), { status: 'draft' }), 409, 'managed_by_config')
      await expectApiError(client.fetch('DELETE', formsApi.admin.form(managed.id)), 409, 'managed_by_config')
      await expectApiError(client.fetch('POST', formsApi.admin.forms, { slug: 'managed-contact', name: 'Taken', definition }), 409, 'managed_by_config')
      const other = await create('Other', stepped, 'draft')
      await expectApiError(client.fetch('PATCH', formsApi.admin.form(other.id), { slug: 'managed-contact' }), 409, 'managed_by_config')
      expect(await find('managed-contact')).toMatchObject({ name: 'Managed contact', status: 'published' })
    })

    it('keeps its password editable', async () => {
      const managed = await find('managed-contact')
      expect((await json(staff.cookie, 'PUT', formsApi.admin.password(managed.id), { password: 'managed-secret' })).status).toBeLessThan(300)
      expect((await json(staff.cookie, 'DELETE', formsApi.admin.password(managed.id))).status).toBeLessThan(300)
    })

    it('never serves or accepts a template, even a published one, and leaves it out of the form lists', async () => {
      expect((await json(undefined, 'GET', formsApi.form('greeting-template'))).status).toBe(404)
      expect((await submit('greeting-template', { hello: 'hi' })).status).toBe(404)
      const templates = await ok(await json(staff.cookie, 'GET', `${formsApi.admin.forms}?type=template`))
      expect(templates.items.map((form: Json) => form.slug)).toContain('greeting-template')
      expect(templates.items.every((form: Json) => form.type === 'template')).toBe(true)
      const forms = await ok(await json(staff.cookie, 'GET', `${formsApi.admin.forms}?type=form&slug=greeting-template`))
      expect(forms.items).toEqual([])
    })

    it('lets staff create, edit and save templates of their own', async () => {
      const client = apiClient({ cookie: staff.cookie })
      const own = await client.json<Json>('POST', formsApi.admin.forms, { slug: 'own-template', name: 'Own template', type: 'template', status: 'published', definition })
      expect(own).toMatchObject({ type: 'template', managed: false })
      expect((await json(undefined, 'GET', formsApi.form('own-template'))).status).toBe(404)
      // Turned into a form it is public; saving a form as a template adds the suffixes.
      expect((await json(staff.cookie, 'PATCH', formsApi.admin.form(own.id), { type: 'form' })).status).toBe(200)
      expect((await json(undefined, 'GET', formsApi.form('own-template'))).status).toBe(200)
      const form = await create('Saved', stepped, 'draft')
      const saved = await ok(await json(staff.cookie, 'POST', formsApi.admin.clone(form.id), { type: 'template' }))
      expect(saved).toMatchObject({ slug: `${form.slug}-template`, name: 'Saved template', type: 'template' })
    })

    it('duplicates into an editable form; a template drops its suffix', async () => {
      const managed = await find('managed-contact')
      const copy = await ok(await json(staff.cookie, 'POST', formsApi.admin.clone(managed.id)))
      expect(copy).toMatchObject({ slug: 'managed-contact-copy', type: 'form', status: 'draft', managed: false })
      expect((await json(staff.cookie, 'PATCH', formsApi.admin.form(copy.id), { name: 'Edited' })).status).toBe(200)

      const template = await find('greeting-template')
      const greeting = await ok(await json(staff.cookie, 'POST', formsApi.admin.clone(template.id)))
      expect(greeting).toMatchObject({ slug: 'greeting', name: 'Greeting', type: 'form', status: 'draft', managed: false })
      const second = await ok(await json(staff.cookie, 'POST', formsApi.admin.clone(template.id)))
      expect(second.slug).toBe('greeting-copy')
    })

    it('refuses update-form over MCP', async () => {
      const managed = await find('managed-contact')
      const token = await mcpToken(staff.cookie, ['forms:manage'])
      const response = await mcpCall(token, 'update-form', { id: managed.id, name: 'Renamed' })
      expect(response.result?.isError, mcpText(response)).toBe(true)
      expect(mcpText(response)).toContain('nuxt.config')
    })
  })

  describe('public form', () => {
    it('serves only published forms, without delivery details', async () => {
      const form = await create('Public', {
        ...stepped,
        delivery: { email: { to: ['hidden@example.com'] } },
      })
      const publicForm = await ok(await json(undefined, 'GET', formsApi.form(form.slug)))
      expect(publicForm.definition.steps).toHaveLength(3)
      expect(publicForm.definition).not.toHaveProperty('delivery')

      const draft = await create('Draft', stepped, 'draft')
      expect((await json(undefined, 'GET', formsApi.form(draft.slug))).status).toBe(404)
      expect((await json(undefined, 'GET', formsApi.form('nope'))).status).toBe(404)
      expect((await submit(draft.slug, {})).status).toBe(404)
    })
  })

  describe('pages', () => {
    it('renders the suggested text for an optional input without submitting the suggestion', { timeout: 30_000 }, async () => {
      const form = await create('Suggested', {
        mode: 'single',
        storage: 'db',
        steps: [{ id: 's', fields: [{ key: 'profile', type: 'text', label: 'Profile', icon: 'i-lucide-link', suggestedValue: 'https://example.test/' }] }],
      })
      const html = await $fetch<string>(`/forms/${form.slug}`)
      expect(html).toContain('placeholder="https://example.test/"')
      expect(html).toContain('i-lucide-link')
      expect(html).toContain('aria-label="Insert https://example.test/ into the empty field"')
      const { id } = await ok(await submit(form.slug, {}))
      const detail = await ok(await json(staff.cookie, 'GET', formsApi.admin.submission(id)))
      expect(detail.answers).toEqual({})
    })

    // The first server render in dev mode compiles the page, which can exceed the 5s default on a busy CI runner.
    it('server-renders the public form and the admin shells', { timeout: 30_000 }, async () => {
      const form = await create('Rendered', {
        mode: 'stepped',
        storage: 'db',
        steps: [{ id: 'one', title: { en: 'Step title' }, fields: [{ key: 'name', type: 'text', label: { en: 'Your name' }, required: true }] }, { id: 'two', fields: [] }],
      })
      const html = await $fetch<string>(`/forms/${form.slug}`)
      expect(html).toContain('Rendered')
      expect(html).toContain('Step 1 of 2')
      expect(html).toContain('Step title')
      expect(html).toContain('Your name')

      expect(await $fetch<string>('/forms/does-not-exist')).toContain('This form could not be found.')
      // Anonymous: the shell renders and shows the "not allowed" state (the API answers 401).
      const admin = await fetch('/admin/forms')
      const adminHtml = await admin.text()
      expect(admin.status, adminHtml.slice(0, 600)).toBe(200)
      expect(adminHtml).toContain('You are not allowed to manage forms.')
    })

    it('server-renders the admin list and editor with the shared page patterns', { timeout: 60_000 }, async () => {
      const form = await create('Patterns', stepped)
      const page = async (path: string) => {
        const response = await fetch(path, { headers: { cookie: staff.cookie } })
        const html = await response.text()
        expect(response.status, html.slice(0, 600)).toBe(200)
        return html
      }

      // List: heading actions, a `RowMenu` trigger named after the row, and no deprecated `Admin*` markup.
      const list = await page('/admin/forms')
      expect(list).toContain('New form')
      expect(list).toContain('Import JSON')
      expect(list).toContain(`aria-label="Actions for ${form.name}"`)

      // Editor: breadcrumb back to the list, status badge, Save and the state tabs.
      const editor = await page(`/admin/forms/${form.id}`)
      expect(editor).toContain('aria-label="breadcrumb"')
      expect(editor).toContain('href="/admin/forms"')
      expect(editor).toContain('>Forms<')
      expect(editor).toContain(`>${form.name}<`)
      expect(editor).toContain('>published<')
      expect(editor).toContain('Save form')
      expect(editor).toContain('Delivery &amp; storage')
      expect(editor).toContain(`aria-label="Actions for ${form.name}"`)

      // A form that does not exist gets an empty state with a way back.
      const missing = await page('/admin/forms/does-not-exist')
      expect(missing).toContain('This form does not exist.')
      expect(missing).toContain('All forms')

      // Submissions: breadcrumb with the form's name.
      const submissions = await page(`/admin/forms/${form.id}/submissions`)
      expect(submissions).toContain('aria-label="breadcrumb"')
      expect(submissions).toContain(`>${form.name}<`)
      expect(submissions).toContain('No submissions yet.')
    })
  })

  describe('FormSelectField', () => {
    it('renders inside UFormField, with the picked form and a link to it in the admin', async () => {
      const empty = await $fetch<string>('/select')
      expect(empty).toContain('data-testid="form-select-field"')
      expect(empty).toContain('Choose a form')
      expect(empty).not.toContain('data-testid="form-select-field-open"')

      const picked = await $fetch<string>('/select?id=f-1&slug=picked-form&name=Picked%20form&key=slug&value=picked-form')
      expect(picked).toContain('Picked form')
      expect(picked).toContain('data-testid="form-select-field-open"')
      expect(picked).toContain('href="/admin/forms/f-1"')
    })
  })

  describe('FormEmbed', () => {
    const embed = (formSlug: string, title = false) => $fetch<string>(`/embed?slug=${formSlug}${title ? '&title=1' : ''}`)

    it('renders a published form inline, optionally with its name', async () => {
      const form = await create('Embedded', { mode: 'single', storage: 'db', steps: [{ id: 'one', fields: [{ key: 'name', type: 'text', label: { en: 'Your name' } }] }] })
      const html = await embed(form.slug)
      expect(html).toContain('data-form-embed')
      expect(html).toContain('not-prose')
      expect(html).toContain('Your name')
      expect(html).not.toContain('<h2 class="mb-4')
      expect(await embed(form.slug, true)).toContain('Embedded')
    })

    it('fails gracefully for unknown and unpublished slugs', async () => {
      const draft = await create('Embedded draft', stepped, 'draft')
      for (const missing of ['does-not-exist', draft.slug]) {
        const html = await embed(missing)
        expect(html).toContain('This form could not be found.')
        expect(html).toContain('after')
      }
    })

    it('renders nothing for API-only forms and a sign-in prompt for user forms', async () => {
      const api = await create('Embedded api', { ...stepped, access: { availability: 'api', auth: 'none' } })
      expect(await embed(api.slug)).not.toContain('data-form-embed')
      const user = await create('Embedded user', { ...stepped, access: { availability: 'web', auth: 'user' } })
      expect(await embed(user.slug)).toContain('Sign in to use this form')
    })
  })

  describe('submitting (storage: db)', () => {
    it('renders row instructions and validates and stores attachments under their own row', async () => {
      const form = await create('Repeated uploads', { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [{
        key: 'items',
        type: 'repeat',
        repeat: { minRows: 1, maxRows: 2, fields: [
          { key: 'instructions', type: 'markdown', content: '**Attach the receipt**' },
          { key: 'receipt', type: 'file', label: 'Receipt', required: true, validation: { accept: ['text/plain'] } },
        ] },
      }] }] })

      expect(await $fetch<string>(`/forms/${form.slug}`)).toContain('<strong>Attach the receipt</strong>')
      const answers = { items: [{ receipt: [{ name: 'fake.txt', size: 1, type: 'text/plain' }] }, {}] }
      const invalid = await submit(form.slug, answers)
      expect(invalid.status).toBe(400)
      expect((await invalid.json() as Json).data.issues.map((issue: Json) => issue.path))
        .toEqual([['items', 0, 'receipt'], ['items', 1, 'receipt']])

      const body = new FormData()
      body.append('answers', JSON.stringify(answers))
      body.append('file:items.0.receipt', new File(['first'], 'first.txt', { type: 'text/plain' }))
      body.append('file:items.1.receipt', new File(['second'], 'second.txt', { type: 'text/plain' }))
      body.append('file:items.2.receipt', new File(['extra'], 'extra.txt', { type: 'text/plain' }))
      const { id } = await ok(await fetch(formsApi.submit(form.slug), { method: 'POST', body }))
      const detail = await ok(await json(staff.cookie, 'GET', formsApi.admin.submission(id)))
      expect(detail.answers.items).toEqual([
        { receipt: [{ name: 'first.txt', size: 5, type: 'text/plain' }] },
        { receipt: [{ name: 'second.txt', size: 6, type: 'text/plain' }] },
      ])
      expect(detail.files.map((file: Json) => file.fieldKey).sort()).toEqual(['items.0.receipt', 'items.1.receipt'])
      const second = detail.files.find((file: Json) => file.fieldKey === 'items.1.receipt')
      const fileUrl = formsApi.admin.submissionFile(id, second.id)
      expect(await (await json(staff.cookie, 'GET', fileUrl)).text()).toBe('second')
      const admin = await $fetch<string>(`/admin/forms/${form.id}/submissions/${id}`, { headers: { cookie: staff.cookie } })
      expect(admin).toContain('Row 2 · Receipt')
      expect(admin).toContain(`href="${fileUrl}"`)
      const csv = await (await json(staff.cookie, 'GET', formsApi.admin.submissionExport(id))).text()
      expect(csv).toContain('"items.2.receipt","items (2) · Receipt","second.txt"')
      expect(csv).not.toContain('instructions')
    })

    it('validates, stores, renders and exports repeatable rows', { timeout: 30_000 }, async () => {
      const form = await create('Repeated', { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [{
        key: 'contacts',
        type: 'repeat',
        label: 'Contacts',
        repeat: { minRows: 1, maxRows: 2, addLabel: { da: 'Tilføj kontakt', en: 'Add contact' }, fields: [
          { key: 'name', type: 'text', label: 'Full name', required: true },
          { key: 'email', type: 'email', label: 'Email', required: true },
        ] },
      }] }] })

      const html = await $fetch<string>(`/forms/${form.slug}`)
      expect(html).toContain('Add contact')
      expect(html).toContain('Full name')
      expect(html).not.toContain('Remove row')

      const missing = await submit(form.slug, { contacts: [] })
      expect(missing.status).toBe(400)
      expect((await missing.json() as Json).data.issues[0].path).toEqual(['contacts'])
      const invalid = await submit(form.slug, { contacts: [{ name: 'Ada', email: 'bad' }] })
      expect(invalid.status).toBe(400)
      expect((await invalid.json() as Json).data.issues[0].path).toEqual(['contacts', 0, 'email'])

      const contacts = [{ name: 'Ada', email: 'ada@example.test' }, { name: '=2+2', email: 'grace@example.test' }]
      const { id } = await ok(await submit(form.slug, { contacts: contacts.map(row => ({ ...row, stray: 'removed' })) }))
      const detail = await ok(await json(staff.cookie, 'GET', formsApi.admin.submission(id)))
      expect(detail.answers.contacts).toEqual(contacts)
      expect(detail.definition.steps[0].fields[0].repeat.fields).toHaveLength(2)
      expect((await ok(await json(staff.cookie, 'GET', formsApi.admin.submissions(form.id)))).items[0].preview[0].value)
        .toContain('Email: ada@example.test')

      const url = formsApi.admin.submissionExport(id)
      expect((await json(undefined, 'GET', url)).status).toBe(401)
      expect((await json(nobody.cookie, 'GET', url)).status).toBe(403)
      const wildcard = await registerUser('Wildcard exporter', 'exporter@wild.test')
      expect((await json(wildcard.cookie, 'GET', url)).status).toBe(403)
      const csv = await json(staff.cookie, 'GET', url)
      expect(csv.status).toBe(200)
      expect(csv.headers.get('content-disposition')).toContain('attachment;')
      expect(csv.headers.get('cache-control')).toBe('no-store')
      expect(await csv.text()).toContain(`"contacts.2.name","Contacts (2) · Full name","'=2+2"`)
    })

    it('validates the whole form, skipping hidden steps', async () => {
      const form = await create('Stepped', stepped)

      const empty = await submit(form.slug, {})
      expect(empty.status).toBe(400)
      const { data } = await empty.json() as Json
      expect(data.issues.map((issue: Json) => issue.path[0]).sort()).toEqual(['kind', 'name', 'terms'])

      // `org` step is only required when kind = org.
      expect((await submit(form.slug, { name: 'Ada', kind: 'org', terms: true })).status).toBe(400)
      expect((await submit(form.slug, { name: 'Ada', kind: 'person', terms: true, orgName: 'stale' })).status).toBe(200)
    })

    it('requires a field shown by notEmpty / empty conditions only when visible', async () => {
      const form = await create('Empty ops', { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [
        { key: 'phone', type: 'text' },
        { key: 'why', type: 'text', required: true, showIf: { field: 'phone', op: 'empty' } },
        { key: 'when', type: 'text', required: true, showIf: { field: 'phone', op: 'notEmpty' } },
      ] }] })
      const missing = async (answers: Json) => {
        const response = await submit(form.slug, answers)
        if (response.status === 200) return []
        return ((await response.json() as Json).data.issues as Json[]).map(issue => issue.path[0])
      }
      expect(await missing({})).toEqual(['why'])
      expect(await missing({ phone: '123' })).toEqual(['when'])
      expect(await missing({ phone: '123', when: 'now' })).toEqual([])
    })

    it('stores answers with the definition snapshot and the signed-in user', async () => {
      const form = await create('Stored', stepped)
      const response = await ok(await submit(form.slug, { name: 'Ada', kind: 'org', orgName: 'Acme', terms: true, injected: 1 }, nobody.cookie))
      expect(response.id).toMatch(/^fsb_/)

      const detail = await ok(await json(staff.cookie, 'GET', formsApi.admin.submission(response.id)))
      expect(detail.answers).toEqual({ name: 'Ada', kind: 'org', orgName: 'Acme', terms: true, logo: [] })
      expect(detail.definition.steps).toHaveLength(3)
      expect(detail.formVersion).toBe(1)
      expect(detail.userId).toBeTypeOf('number')
      expect(detail.deliveryStatus).toBe('none')

      const list = await ok(await json(staff.cookie, 'GET', formsApi.admin.submissions(form.id)))
      expect(list).toMatchObject({ total: 1, page: 1, pageSize: 20 })
      expect(list.items).toHaveLength(1)
      expect(list.items[0].preview[0]).toEqual({ label: 'name', value: 'Ada' })
    })

    it('keeps the snapshot when the definition is edited later', async () => {
      const form = await create('Versioned', stepped)
      const { id } = await ok(await submit(form.slug, { name: 'Ada', kind: 'person', terms: true }))

      const edited = structuredClone(stepped)
      edited.steps[0]!.fields.push({ key: 'extra', type: 'text', required: true })
      const patched = await ok(await json(staff.cookie, 'PATCH', formsApi.admin.form(form.id), { definition: edited }))
      expect(patched.version).toBe(2)
      // Same definition again does not bump the version.
      expect((await ok(await json(staff.cookie, 'PATCH', formsApi.admin.form(form.id), { definition: edited }))).version).toBe(2)

      const detail = await ok(await json(staff.cookie, 'GET', formsApi.admin.submission(id)))
      expect(detail.formVersion).toBe(1)
      expect(detail.definition.steps[0].fields.map((field: Json) => field.key)).toEqual(['name', 'kind'])
      expect((await submit(form.slug, { name: 'Ada', kind: 'person', terms: true })).status).toBe(400)
    })

    it('uploads files, enforces limits and serves them to staff only', async () => {
      const form = await create('Files', stepped)
      const send = (files: { name: string, type: string, content: string }[]) => {
        const body = new FormData()
        body.append('answers', JSON.stringify({ name: 'Ada', kind: 'person', terms: true }))
        body.append('locale', 'en')
        for (const file of files) body.append('file:logo', new File([file.content], file.name, { type: file.type }))
        return fetch(formsApi.submit(form.slug), { method: 'POST', body })
      }

      expect((await send([{ name: 'big.txt', type: 'text/plain', content: 'x'.repeat(2000) }])).status).toBe(400)
      expect((await send([{ name: 'a.pdf', type: 'application/pdf', content: 'x' }])).status).toBe(400)

      const { id } = await ok(await send([{ name: 'notes.txt', type: 'text/plain', content: 'hello' }]))
      const detail = await ok(await json(staff.cookie, 'GET', formsApi.admin.submission(id)))
      expect(detail.files).toHaveLength(1)
      expect(detail.answers.logo).toEqual([{ name: 'notes.txt', size: 5, type: 'text/plain' }])

      const url = formsApi.admin.submissionFile(id, detail.files[0].id)
      expect((await json(undefined, 'GET', url)).status).toBe(401)
      expect((await json(nobody.cookie, 'GET', url)).status).toBe(403)
      const download = await json(staff.cookie, 'GET', url)
      expect(download.status).toBe(200)
      expect(await download.text()).toBe('hello')
      expect(download.headers.get('content-disposition')).toContain('notes.txt')
    })
  })

  describe('access control', () => {
    const open: FormDefinition = { mode: 'single', storage: 'db', steps: [{ id: 'main', fields: [{ key: 'message', type: 'text', required: true }] }] }
    const withAccess = (access: FormDefinition['access']): FormDefinition => ({ ...open, access })
    const answers = { message: 'hi' }
    const headers = (extra: Record<string, string>) => ({ 'content-type': 'application/json', ...extra })
    const post = (formSlug: string, extra: Record<string, string> = {}) =>
      fetch(formsApi.submit(formSlug), { method: 'POST', headers: headers(extra), body: JSON.stringify({ answers, locale: 'en' }) })
    const get = (formSlug: string, extra: Record<string, string> = {}) => fetch(formsApi.form(formSlug), { headers: extra })

    it('keeps definitions without access open (default)', async () => {
      const form = await create('No access', open)
      expect((await post(form.slug)).status).toBe(200)
      expect((await ok(await get(form.slug))).definition.access).toBeUndefined()
      const info = await ok(await fetch(formsApi.access(form.slug)))
      expect(info.access).toEqual({ availability: 'web', auth: 'none' })
      expect(await $fetch<string>(`/forms/${form.slug}`)).toContain('No access')
    })

    it('closes a form outside its schedule and reopens it inside', async () => {
      const day = 86400000
      const range = (from: number, to: number) => ({ type: 'range' as const, from: new Date(Date.now() + from).toISOString(), to: new Date(Date.now() + to).toISOString() })

      const early = await create('Not yet open', withAccess({ availability: 'web', auth: 'none', schedule: range(day, 2 * day) }))
      const closed = await get(early.slug)
      expect(closed.status).toBe(403)
      expect((await post(early.slug)).status).toBe(403)
      const info = await ok(await fetch(formsApi.access(early.slug)))
      expect(info.open).toBe(false)
      expect(info.opensAt).toBeTruthy()

      const current = await create('Open now', withAccess({ availability: 'web', auth: 'none', schedule: range(-day, day) }))
      expect((await post(current.slug)).status).toBe(200)
      expect((await ok(await fetch(formsApi.access(current.slug)))).open).toBe(true)

      const yearly = await create('Every year', withAccess({
        availability: 'web',
        auth: 'none',
        schedule: { type: 'yearly', timezone: 'UTC', from: { month: 1, day: 1, time: '00:00' }, to: { month: 12, day: 31, time: '23:59' } },
      }))
      expect((await post(yearly.slug)).status).toBe(200)
    })

    it('clones a form as a draft with a fresh slug', async () => {
      const original = await create('Cloneable', open)
      const copy = await ok(await json(staff.cookie, 'POST', formsApi.admin.clone(original.id)))
      expect(copy.id).not.toBe(original.id)
      expect(copy.slug).toBe(`${original.slug}-copy`)
      expect(copy.status).toBe('draft')
      expect(copy.definition).toEqual(original.definition)
      const again = await ok(await json(staff.cookie, 'POST', formsApi.admin.clone(original.id)))
      expect(again.slug).toBe(`${original.slug}-copy-2`)
      expect((await json(nobody.cookie, 'POST', formsApi.admin.clone(original.id))).status).toBe(403)
      expect((await json(staff.cookie, 'POST', formsApi.admin.clone('nope'))).status).toBe(404)
    })

    it('rejects token access on a form that is not API only', async () => {
      const bad = await json(staff.cookie, 'POST', formsApi.admin.forms, { slug: slug('bad-token'), name: 'Bad', definition: withAccess({ availability: 'web', auth: 'token' }) })
      expect(bad.status).toBe(400)
    })

    it('api-only forms have no public page but the API still works', async () => {
      const form = await create('Api only', withAccess({ availability: 'api', auth: 'none' }))
      expect((await fetch(`/forms/${form.slug}`)).status).toBe(404)
      expect((await get(form.slug)).status).toBe(200)
      expect((await post(form.slug)).status).toBe(200)
    })

    it('user: needs a session', async () => {
      const form = await create('Users only', withAccess({ availability: 'web', auth: 'user' }))
      expect((await post(form.slug)).status).toBe(401)
      expect((await get(form.slug)).status).toBe(401)
      expect((await post(form.slug, { cookie: nobody.cookie })).status).toBe(200)
      expect((await get(form.slug, { cookie: nobody.cookie })).status).toBe(200)
      expect((await ok(await fetch(formsApi.access(form.slug), { headers: { cookie: nobody.cookie } }))).signedIn).toBe(true)
    })

    it('token: wrong 401, right 200 (bearer or header), revoked 401, secrets never leak', async () => {
      const form = await create('Token form', withAccess({ availability: 'api', auth: 'token' }))
      expect((await post(form.slug)).status).toBe(401)
      expect((await post(form.slug, { authorization: 'Bearer ffk_wrong' })).status).toBe(401)

      expect((await json(nobody.cookie, 'POST', formsApi.admin.tokens(form.id), { name: 'x' })).status).toBe(403)
      const created = await ok(await json(staff.cookie, 'POST', formsApi.admin.tokens(form.id), { name: 'Mobile' }))
      expect(created.token).toMatch(/^ffk_/)
      expect(created.prefix).toBe(created.token.slice(0, 8))

      expect((await post(form.slug, { authorization: `Bearer ${created.token}` })).status).toBe(200)
      expect((await post(form.slug, { 'x-form-token': created.token })).status).toBe(200)
      expect((await get(form.slug, { authorization: `Bearer ${created.token}` })).status).toBe(200)

      const listed = await ok(await json(staff.cookie, 'GET', formsApi.admin.tokens(form.id))) as unknown as Json[]
      expect(listed).toHaveLength(1)
      expect(listed[0]).not.toHaveProperty('token')
      expect(listed[0]).not.toHaveProperty('tokenHash')
      expect(listed[0]!.lastUsedAt).toBeTypeOf('string')
      expect(JSON.stringify(listed)).not.toContain(created.token)

      for (const url of [formsApi.form(form.slug), formsApi.access(form.slug)]) {
        const body = await (await fetch(url, { headers: { authorization: `Bearer ${created.token}` } })).text()
        expect(body).not.toContain(created.token)
        expect(body).not.toContain('tokenHash')
      }

      expect((await json(staff.cookie, 'DELETE', formsApi.admin.token(form.id, created.id))).status).toBe(204)
      const afterRevoke = await ok(await json(staff.cookie, 'GET', formsApi.admin.tokens(form.id))) as unknown as Json[]
      expect(afterRevoke[0]!.revokedAt, JSON.stringify(afterRevoke)).toBeTypeOf('string')
      expect((await post(form.slug, { authorization: `Bearer ${created.token}` })).status).toBe(401)
      expect((await json(staff.cookie, 'DELETE', formsApi.admin.token(form.id, 'nope'))).status).toBe(404)
    })

    it('token of another form is not accepted', async () => {
      const first = await create('Token A', withAccess({ availability: 'api', auth: 'token' }))
      const second = await create('Token B', withAccess({ availability: 'api', auth: 'token' }))
      const { token } = await ok(await json(staff.cookie, 'POST', formsApi.admin.tokens(first.id), { name: 'A' }))
      expect((await post(first.slug, { authorization: `Bearer ${token}` })).status).toBe(200)
      expect((await post(second.slug, { authorization: `Bearer ${token}` })).status).toBe(401)
    })

    it('password: closed until set, wrong 401, right 200, hash never returned, clearing closes again', async () => {
      const form = await create('Password form', withAccess({ availability: 'web', auth: 'password' }))
      const passwordUrl = formsApi.admin.password(form.id)
      expect((await post(form.slug, { 'x-form-password': 'anything' })).status).toBe(401)
      expect(await ok(await json(staff.cookie, 'GET', passwordUrl))).toEqual({ set: false })
      expect((await json(staff.cookie, 'PUT', passwordUrl, { password: 'abc' })).status).toBe(400)

      const saved = await ok(await json(staff.cookie, 'PUT', passwordUrl, { password: 'open-sesame' }))
      expect(saved).toEqual({ set: true })
      expect(await ok(await json(staff.cookie, 'GET', passwordUrl))).toEqual({ set: true })
      const adminForm = JSON.stringify(await ok(await json(staff.cookie, 'GET', formsApi.admin.form(form.id))))
      expect(adminForm).not.toContain('open-sesame')
      expect(adminForm).not.toContain('passwordHash')

      expect((await post(form.slug)).status).toBe(401)
      expect((await post(form.slug, { 'x-form-password': 'wrong' })).status).toBe(401)
      expect((await get(form.slug, { 'x-form-password': 'wrong' })).status).toBe(401)
      expect((await post(form.slug, { 'x-form-password': 'open-sesame' })).status).toBe(200)
      const definition = await ok(await get(form.slug, { 'x-form-password': 'open-sesame' }))
      expect(JSON.stringify(definition)).not.toContain('open-sesame')

      const html = await $fetch<string>(`/forms/${form.slug}`)
      expect(html).toContain('This form is protected')

      expect((await json(staff.cookie, 'DELETE', passwordUrl)).status).toBe(204)
      expect(await ok(await json(staff.cookie, 'GET', passwordUrl))).toEqual({ set: false })
      expect((await post(form.slug, { 'x-form-password': 'open-sesame' })).status).toBe(401)
    }, 30_000)
  })

  describe('captcha', () => {
    const captchaForm = (provider: 'turnstile' | 'recaptcha' | 'hcaptcha' = 'turnstile', access?: FormDefinition['access']): FormDefinition => ({
      mode: 'single',
      storage: 'db',
      ...(access ? { access } : {}),
      steps: [{ id: 'main', fields: [
        { key: 'message', type: 'text', required: true },
        { key: 'human', type: 'captcha', captcha: { provider } },
      ] }],
    })
    const send = (formSlug: string, answers: Json, extra: Record<string, string> = {}) =>
      fetch(formsApi.submit(formSlug), { method: 'POST', headers: { 'content-type': 'application/json', ...extra }, body: JSON.stringify({ answers, locale: 'en' }) })

    it('accepts a valid token without storing or delivering it', async () => {
      await $fetch('/api/test/captured?reset=1')
      const form = await create('Captcha ok', captchaForm())
      const response = await send(form.slug, { message: 'hi', human: 'good-token' })
      const result = await ok(response)
      expect(JSON.stringify(result)).not.toContain('good-token')

      const stored = await ok(await json(staff.cookie, 'GET', formsApi.admin.submission(result.id)))
      expect(stored.answers).toEqual({ message: 'hi' })
      expect(JSON.stringify(stored)).not.toContain('good-token')
      const captured = await $fetch<Json[]>('/api/test/captured')
      expect(captured.find(entry => entry.slug === form.slug)?.answers).toEqual({ message: 'hi' })
    })

    it('rejects an invalid token with an issue on the captcha field and stores nothing', async () => {
      const form = await create('Captcha bad', captchaForm('recaptcha'))
      const before = (await counts()).submissions
      const response = await send(form.slug, { message: 'hi', human: 'bad-token' })
      expect(response.status).toBe(400)
      const { data } = await response.json() as Json
      expect(data.issues).toEqual([{ path: ['human'], message: expect.any(String) }])
      expect((await counts()).submissions).toBe(before)
    })

    it('requires a token', async () => {
      const form = await create('Captcha missing', captchaForm())
      const response = await send(form.slug, { message: 'hi' })
      expect(response.status).toBe(400)
      expect(((await response.json()) as Json).data.issues.map((issue: Json) => issue.path[0])).toEqual(['human'])
      expect((await send(form.slug, { message: 'hi', human: '' })).status).toBe(400)
    })

    it('passes the provider to the verification hook', async () => {
      const form = await create('Captcha provider', captchaForm('hcaptcha'))
      expect((await send(form.slug, { message: 'hi', human: 'good-token' })).status).toBe(400)
      expect((await send(form.slug, { message: 'hi', human: 'good-hcaptcha' })).status).toBe(200)
    })

    it('fails closed when the provider has no secret key', async () => {
      const form = await create('Captcha unconfigured', captchaForm())
      const before = (await counts()).submissions
      const response = await send(form.slug, { message: 'hi', human: 'real-looking-token' })
      expect(response.status).toBe(500)
      expect(await response.text()).toContain('not configured')
      expect((await counts()).submissions).toBe(before)
    })

    it('is skipped for submissions with a valid API token', async () => {
      const form = await create('Captcha token', captchaForm('turnstile', { availability: 'api', auth: 'token' }))
      const { token } = await ok(await json(staff.cookie, 'POST', formsApi.admin.tokens(form.id), { name: 'bot' }))
      expect((await send(form.slug, { message: 'hi' })).status).toBe(401)
      const response = await send(form.slug, { message: 'hi', human: 'bad-token' }, { authorization: `Bearer ${token}` })
      expect(response.status, await response.clone().text()).toBe(200)
      const stored = await ok(await json(staff.cookie, 'GET', formsApi.admin.submission((await response.json() as Json).id)))
      expect(stored.answers).toEqual({ message: 'hi' })
    })

    it('does not require a captcha hidden by a condition', async () => {
      const form = await create('Captcha hidden', { mode: 'single', storage: 'db', steps: [{ id: 'main', fields: [
        { key: 'kind', type: 'radio', options: [{ value: 'bot', label: 'Bot' }, { value: 'human', label: 'Human' }] },
        { key: 'human', type: 'captcha', showIf: { field: 'kind', op: 'eq', value: 'human' } },
      ] }] })
      expect((await send(form.slug, { kind: 'bot' })).status).toBe(200)
      expect((await send(form.slug, { kind: 'human' })).status).toBe(400)
      expect((await send(form.slug, { kind: 'human', human: 'good-token' })).status).toBe(200)
    })

    describe('secrets', () => {
      const secretsUrl = formsApi.admin.secrets
      const put = (id: string, key: string, value: string) => json(staff.cookie, 'PUT', formsApi.admin.secret(id, key), { value })
      const stored = () => $fetch<{ formId: string, secrets: string }[]>('/api/test/secrets')

      it('is staff only', async () => {
        const form = await create('Secrets gate', captchaForm())
        expect((await json(undefined, 'GET', secretsUrl(form.id))).status).toBe(401)
        expect((await json(nobody.cookie, 'GET', secretsUrl(form.id))).status).toBe(403)
        expect((await json(nobody.cookie, 'PUT', formsApi.admin.secret(form.id, 'captcha.turnstile.secretKey'), { value: 'x' })).status).toBe(403)
        expect((await json(nobody.cookie, 'DELETE', formsApi.admin.secret(form.id, 'captcha.turnstile.secretKey'))).status).toBe(403)
      })

      it('stores a secret write-only: names and sources come back, never values', async () => {
        const form = await create('Secrets roundtrip', captchaForm('turnstile'))
        expect(await ok(await json(staff.cookie, 'GET', secretsUrl(form.id)))).toEqual({
          keys: [],
          captcha: { turnstile: { source: 'unset' }, recaptcha: { source: 'env' }, hcaptcha: { source: 'unset' } },
          unreadable: false,
        })

        const saved = await put(form.id, 'captcha.turnstile.secretKey', 'plain-turnstile-secret')
        const body = await saved.text()
        expect(saved.status, body).toBe(200)
        expect(body).not.toContain('plain-turnstile-secret')
        expect(JSON.parse(body)).toMatchObject({ keys: ['captcha.turnstile.secretKey'], captcha: { turnstile: { source: 'form' } } })

        const listed = await (await json(staff.cookie, 'GET', secretsUrl(form.id))).text()
        expect(listed).not.toContain('plain-turnstile-secret')
        const admin = await (await json(staff.cookie, 'GET', formsApi.admin.form(form.id))).text()
        expect(admin).not.toContain('plain-turnstile-secret')
        expect(await (await fetch(formsApi.form(form.slug))).text()).not.toContain('plain-turnstile-secret')

        expect((await json(staff.cookie, 'DELETE', formsApi.admin.secret(form.id, 'captcha.turnstile.secretKey'))).status).toBe(204)
        expect(await ok(await json(staff.cookie, 'GET', secretsUrl(form.id)))).toMatchObject({ keys: [], captcha: { turnstile: { source: 'unset' } } })
        expect((await stored()).find(row => row.formId === form.id)).toBeUndefined()
      })

      it('rejects keys outside the allowlist and empty values', async () => {
        const form = await create('Secrets allowlist', captchaForm())
        expect((await put(form.id, 'something.else', 'x')).status).toBe(400)
        expect((await put(form.id, 'captcha.turnstile.secretKey', '   ')).status).toBe(400)
        expect((await json(staff.cookie, 'DELETE', formsApi.admin.secret(form.id, 'something.else'))).status).toBe(400)
        expect((await put('frm_missing', 'captcha.turnstile.secretKey', 'x')).status).toBe(404)
      })

      it('encrypts the stored value', async () => {
        const form = await create('Secrets cipher', captchaForm('hcaptcha'))
        expect((await put(form.id, 'captcha.hcaptcha.secretKey', 'plaintext-hcaptcha-secret')).status).toBe(200)
        const rows = await stored()
        const row = rows.find(entry => entry.formId === form.id)
        expect(row, JSON.stringify(rows)).toBeDefined()
        expect(row!.secrets).not.toContain('plaintext-hcaptcha-secret')
        expect(row!.secrets).not.toContain('captcha.hcaptcha')
        expect(Object.keys(JSON.parse(row!.secrets)).sort()).toEqual(['ct', 'iv', 'tag'])
        // Replacing the secret re-encrypts with a new IV.
        expect((await put(form.id, 'captcha.hcaptcha.secretKey', 'plaintext-hcaptcha-secret')).status).toBe(200)
        const again = (await stored()).find(entry => entry.formId === form.id)!
        expect(JSON.parse(again.secrets).iv).not.toBe(JSON.parse(row!.secrets).iv)
      })

      it('verifies with the form secret over the environment one', async () => {
        const form = await create('Secrets precedence', captchaForm('recaptcha'))
        const send = (token: string) => submit(form.slug, { message: 'hi', human: token })
        // No form secret: the environment key is used.
        expect((await send('secret:env-recaptcha-secret')).status).toBe(200)
        expect((await send('secret:form-recaptcha-secret')).status).toBe(400)

        expect((await put(form.id, 'captcha.recaptcha.secretKey', 'form-recaptcha-secret')).status).toBe(200)
        expect((await send('secret:form-recaptcha-secret')).status).toBe(200)
        expect((await send('secret:env-recaptcha-secret')).status).toBe(400)
        expect(await ok(await json(staff.cookie, 'GET', secretsUrl(form.id)))).toMatchObject({ captcha: { recaptcha: { source: 'form' } } })

        // Another form keeps using the environment key.
        const other = await create('Secrets other', captchaForm('recaptcha'))
        expect((await submit(other.slug, { message: 'hi', human: 'secret:env-recaptcha-secret' })).status).toBe(200)

        expect((await json(staff.cookie, 'DELETE', formsApi.admin.secret(form.id, 'captcha.recaptcha.secretKey'))).status).toBe(204)
        expect((await send('secret:env-recaptcha-secret')).status).toBe(200)
      })

      it('fails closed with a form secret for another provider only', async () => {
        const form = await create('Secrets provider', captchaForm('turnstile'))
        expect((await put(form.id, 'captcha.hcaptcha.secretKey', 'hc-secret')).status).toBe(200)
        // The hook sees no secret for turnstile; a token it leaves alone falls through to the built-in check, which fails closed.
        expect((await submit(form.slug, { message: 'hi', human: 'secret:hc-secret' })).status).toBe(400)
        expect((await submit(form.slug, { message: 'hi', human: 'real-looking-token' })).status).toBe(500)
      })
    })

    it('rejects a condition on a captcha field in the definition', async () => {
      const bad = await json(staff.cookie, 'POST', formsApi.admin.forms, { slug: slug('captcha-cond'), name: 'Bad', definition: { mode: 'single', storage: 'db', steps: [{ id: 'main', fields: [
        { key: 'human', type: 'captcha' },
        { key: 'after', type: 'text', showIf: { field: 'human', op: 'notEmpty' } },
      ] }] } })
      expect(bad.status).toBe(400)
    })
  })

  describe('company lookup', () => {
    // The fixture's `custom` driver answers through `forms:company:lookup` (`server/plugins/company-register.ts`), so
    // no network is used.
    const lookup = (query: string) => json(undefined, 'GET', `${formsApi.lookupCompany}?${query}`)

    it('finds a company by number, in any common notation', async () => {
      expect(await ok(await lookup('country=DK&number=12345674'))).toEqual([
        { country: 'DK', number: '12345674', name: 'Example Holding ApS', address: 'Eksempelvej 12', postalCode: '0800', city: 'Høje Taastrup', active: true },
      ])
      expect(await ok(await lookup(`country=DK&number=${encodeURIComponent('DK 12 34 56 74')}`))).toHaveLength(1)
      expect((await ok(await lookup('country=DK&number=22222228')))[0]).toMatchObject({ number: '22222228', active: false })
    })

    it('answers an empty list for a valid number the register does not know', async () => {
      expect(await ok(await lookup('country=DK&number=33333331'))).toEqual([])
    })

    it('checks the country and the number format before looking anything up', async () => {
      const bad = ['country=DK&number=12345675', 'country=DK&number=1234', 'country=DK&number=1234567a', 'country=DK', '',
        'country=DK&number=12345674&name=Example', 'country=DK&name=E', 'number=12345674', 'country=XX&number=12345674']
      for (const query of bad) expect((await lookup(query)).status, query).toBe(400)
      const calls = await $fetch<string[]>('/api/test/company-calls')
      expect(calls).not.toContain('DK:12345675')
      expect(calls).not.toContain('DK:1234')
    })

    it('searches companies by the start of their name', async () => {
      const found = await ok(await lookup('country=DK&name=Example'))
      expect(found.map((company: Json) => company.number)).toEqual(['12345674', '22222228'])
      expect(await ok(await lookup('country=DK&name=Nothing'))).toEqual([])
    })

    it('asks a driver module set by path, and caches what it finds', async () => {
      const company = { country: 'NO', number: '987654325', name: 'Eksempel Holding AS', address: 'Eksempelveien 50', postalCode: '4035', city: 'Stavanger', active: true }
      expect(await ok(await lookup(`country=NO&number=${encodeURIComponent('NO 987 654 325 MVA')}`))).toEqual([company])
      expect(await ok(await lookup('country=NO&number=987654325'))).toEqual([company])
      expect(await ok(await lookup('country=NO&name=eksempel'))).toEqual([company])
      expect((await lookup('country=NO&number=987654326')).status).toBe(400)
      const calls = await $fetch<string[]>('/api/test/company-calls')
      expect(calls.filter(call => call === 'NO:987654325')).toHaveLength(1)
      expect(calls).not.toContain('NO:987654326')
    })

    it('answers 502 when the register cannot be reached', async () => {
      expect((await lookup('country=NO&number=987654333')).status).toBe(502)
    })

    it('rejects a lookup on a non-text field or a fill target that does not exist', async () => {
      const bad = (fields: FormDefinition['steps'][number]['fields']) =>
        json(staff.cookie, 'POST', formsApi.admin.forms, { slug: slug('cvr-bad'), name: 'Bad', definition: { mode: 'single', storage: 'db', steps: [{ id: 'main', fields }] } })
      expect((await bad([{ key: 'cvr', type: 'text', lookup: { type: 'company', country: 'DK', fill: { name: 'missing' } } }])).status).toBe(400)
      expect((await bad([{ key: 'cvr', type: 'number', lookup: { type: 'company', country: 'DK' } }])).status).toBe(400)
      expect((await bad([{ key: 'cvr', type: 'text', lookup: { type: 'company', country: 'DK', fill: { name: 'company' } } }, { key: 'company', type: 'text' }])).status).toBe(201)
    })
  })

  describe('delivery', () => {
    const single = (storage: 'db' | 'none'): FormDefinition => ({
      mode: 'single',
      storage,
      steps: [{ id: 'main', fields: [{ key: 'message', type: 'textarea', required: true }] }],
    })

    it('emits forms:submitted and records delivery failures without failing a stored submission', async () => {
      await $fetch('/api/test/captured?reset=1')
      const form = await create('Failing', single('db'))
      const failing = await ok(await json(staff.cookie, 'PATCH', formsApi.admin.form(form.id), { slug: slug('failing') }))

      const { id } = await ok(await submit(failing.slug, { message: 'hi' }))
      const detail = await ok(await json(staff.cookie, 'GET', formsApi.admin.submission(id)))
      expect(detail.deliveryStatus).toBe('failed')
      expect(detail.deliveryError).toBe('listener failed')

      const captured = await $fetch<Json[]>('/api/test/captured')
      expect(captured).toEqual([expect.objectContaining({ slug: failing.slug, submissionId: id, stored: true })])
    })

    it('emails a custom body with variables replaced and every value escaped', async () => {
      await $fetch('/api/test/mails?reset=1')
      const form = await create('Custom body', {
        mode: 'single',
        storage: 'db',
        steps: [{ id: 'main', fields: [
          { key: 'name', type: 'text', required: true, label: 'Name' },
          { key: 'kind', type: 'select', options: [{ value: 'a', label: { en: 'Alpha', da: 'Alfa' } }] },
          { key: 'message', type: 'textarea' },
        ] }],
        delivery: { email: {
          to: ['owner@example.com'],
          subject: 'Hello {{ answer.name }} via {{form.name}}',
          body: { en: 'Form {{ form.name }} ({{form.slug}} v{{form.version}})\nId: {{submission.id}}\nKind: {{answer.kind}}\nMsg: {{answer.message}}\nNope: [{{nope}}]\n{{answers}}' },
        } },
      })

      const evil = '<script>alert(1)</script> {{form.name}}'
      const { id } = await ok(await submit(form.slug, { name: 'Eve\nBcc: x@example.com', kind: 'a', message: evil }))

      const mails = await $fetch<Json[]>('/api/test/mails')
      expect(mails).toHaveLength(1)
      const [mail] = mails as [Json]
      expect(mail.subject).toBe('Hello Eve Bcc: x@example.com via Custom body')
      expect(mail.text).toContain(`Form Custom body (${form.slug} v1)\nId: ${id}\nKind: Alpha\nMsg: ${evil}\nNope: []\n`)
      expect(mail.text).toContain(`Name: Eve\nBcc: x@example.com`)
      expect(mail.body).not.toContain('<script>')
      expect(mail.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt; {{form.name}}')
      expect(mail.body).toContain('<br>')
    })

    it('storage: none writes nothing, emits the hook and surfaces delivery errors', async () => {
      await $fetch('/api/test/captured?reset=1')
      const before = await counts()

      const form = await create('Mail only', single('none'))
      const response = await ok(await submit(form.slug, { message: 'hello' }))
      expect(response.id).toBeNull()
      expect(await counts()).toEqual(before)
      expect(await $fetch<Json[]>('/api/test/captured')).toEqual([
        expect.objectContaining({ slug: form.slug, submissionId: null, stored: false, answers: { message: 'hello' } }),
      ])
      expect((await submit(form.slug, {})).status).toBe(400)

      const failing = await ok(await json(staff.cookie, 'POST', formsApi.admin.forms, {
        slug: slug('failing-none'), name: 'Failing none', status: 'published', definition: single('none'),
      }))
      expect((await submit(failing.slug, { message: 'hello' })).status).toBe(502)
      expect(await counts()).toEqual(before)
    })
  })

  describe('import', () => {
    it('inserts new slugs and skips existing ones, never overwriting', async () => {
      const entry = (name: string) => ({ slug: 'imported-form', name, definition: { mode: 'single', steps: [{ id: 's', fields: [] }] } })
      const first = await ok(await json(staff.cookie, 'POST', formsApi.admin.import, { forms: [entry('First')] }))
      expect(first).toEqual({ inserted: ['imported-form'], skipped: [] })
      const second = await ok(await json(staff.cookie, 'POST', formsApi.admin.import, { forms: [entry('Second')] }))
      expect(second).toEqual({ inserted: [], skipped: ['imported-form'] })

      const list = await ok(await json(staff.cookie, 'GET', `${formsApi.admin.forms}?q=imported-form`))
      const items = list.items as Json[]
      expect(items.find(form => form.slug === 'imported-form')?.name).toBe('First')
      expect(items.find(form => form.slug === 'imported-form')?.status).toBe('draft')
    })
  })

  describe('API tokens', () => {
    const createToken = async (cookie: string, scopes: string[]) => {
      const response = await fetch(authApi.me.tokens, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ name: 'test', scopes }),
      })
      expect(response.status, await response.clone().text()).toBeLessThan(300)
      return (await response.json() as { token: string }).token
    }
    const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

    it('lets a staff token manage forms only with the scope, and the role still decides', async () => {
      const manage = await createToken(staff.cookie, ['forms:manage'])
      expect((await fetch(formsApi.admin.forms, { headers: bearer(manage) })).status).toBe(200)
      expect((await fetch(formsApi.admin.forms, { headers: bearer(await createToken(staff.cookie, ['forms:submit'])) })).status).toBe(403)
      // Staff scopes are not even offered to, or accepted from, users whose roles do not hold them.
      expect(await scopesFor(nobody.cookie)).not.toContain('forms:manage')
      expect(await scopesFor(nobody.cookie)).toContain('forms')
      expect(await scopesFor(staff.cookie)).toEqual(expect.arrayContaining(['forms:manage', 'forms:pii']))
      expect(await tokenStatus(nobody.cookie, ['forms:manage'])).toBe(403)
    })

    it('does not cover the sensitive forms:pii with forms:*, only with the permission by name', async () => {
      const wild = await registerUser('Wild', 'wild@wild.test')
      // `forms:*` covers forms:manage (and the session-only forms:credentials), not forms:pii.
      expect(await scopesFor(wild.cookie)).toContain('forms:manage')
      expect(await scopesFor(wild.cookie)).not.toContain('forms:pii')
      expect(await tokenStatus(wild.cookie, ['forms:manage'])).toBeLessThan(300)
      expect(await tokenStatus(wild.cookie, ['forms:pii'])).toBe(403)

      const form = await create('Wild pii', definition)
      await ok(await submit(form.slug, { secret: 'wild-private-answer' }))
      const wildToken = await mcpToken(wild.cookie, ['forms:*'])
      const listed = await mcpCall(wildToken, 'list-submissions', { formId: form.id })
      expect(listed.result?.isError, mcpText(listed)).toBeFalsy()
      expect(mcpText(listed)).toContain('forms:pii')
      expect(mcpText(listed)).not.toContain('wild-private-answer')

      // The formsmanager role holds forms:pii by name.
      const named = await mcpToken(staff.cookie, ['forms:manage', 'forms:pii'])
      expect(mcpText(await mcpCall(named, 'list-submissions', { formId: form.id }))).toContain('wild-private-answer')
    })

    it('keeps a bearer token without forms:submit anonymous on the public routes', async () => {
      const form = await create('Signed in only', { mode: 'single', storage: 'db', access: { availability: 'api', auth: 'user' }, steps: [{ id: 's', fields: [] }] })
      const manageOnly = await createToken(staff.cookie, ['forms:manage'])
      await expectApiError(apiClient({ bearer: manageOnly }).json('POST', formsApi.submit(form.slug), { answers: {}, locale: 'en' }), 401)
      const submitToken = await createToken(nobody.cookie, ['forms:submit'])
      expect(await apiClient({ bearer: submitToken }).json('POST', formsApi.submit(form.slug), { answers: {}, locale: 'en' })).toMatchObject({ ok: true })
    })

    it('does not mistake per-form tokens for credentials', async () => {
      // `ffk_` tokens are claimed by nobody here, so a signed-in session keeps working next to one.
      expect((await fetch(formsApi.admin.forms, { headers: { cookie: staff.cookie, authorization: 'Bearer ffk_form-token' } })).status).toBe(200)
    })
  })

  describe('admin lists', () => {
    it('pages, searches, filters and sorts the form list', async () => {
      const tag = `zz-list-${Date.now()}`
      const a = await create(`${tag} Alpha`, { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [] }] })
      await create(`${tag} Beta`, { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [] }] }, 'draft')
      const c = await create(`${tag} Gamma`, { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [] }] })
      await ok(await submit(c.slug, {}))
      await ok(await submit(c.slug, {}))

      const staffApi = apiClient({ cookie: staff.cookie })
      type FormsList = { items: Json[], total: number, page: number, pageSize: number }
      const list = (query: string) => staffApi.json<FormsList>('GET', `${formsApi.admin.forms}?q=${tag}&${query}`)

      const all = await list('sort=name&order=asc')
      expect(all).toMatchObject({ total: 3, page: 1, pageSize: 20 })
      expect(all.items.map(form => form.name)).toEqual([`${tag} Alpha`, `${tag} Beta`, `${tag} Gamma`])
      expect(Object.keys(all.items[0]!).sort()).toEqual(['id', 'managed', 'mode', 'name', 'slug', 'status', 'storage', 'submissionCount', 'type', 'updatedAt', 'version'])

      const paged = await list('sort=name&order=asc&pageSize=2&page=2')
      expect(paged).toMatchObject({ total: 3, page: 2, pageSize: 2 })
      expect(paged.items.map(form => form.id)).toEqual([c.id])

      expect((await list('status=draft')).items.map(form => form.name)).toEqual([`${tag} Beta`])
      expect((await list('sort=submissionCount&order=desc')).items[0]).toMatchObject({ id: c.id, submissionCount: 2 })

      expect((await staffApi.fetch('DELETE', formsApi.admin.form(a.id))).status).toBe(204)
      const unarchived = (await list('archived=false')).items.map(form => form.id)
      expect(unarchived).toHaveLength(2)
      expect(unarchived).not.toContain(a.id)

      // `id` / `slug` match one form exactly, whatever its status (`FormSelectField` resolves its value with them).
      expect((await list(`id=${a.id}`)).items.map(form => form.id)).toEqual([a.id])
      expect((await staffApi.json<FormsList>('GET', `${formsApi.admin.forms}?slug=${c.slug}`)).items.map(form => form.id)).toEqual([c.id])
      expect((await staffApi.json<FormsList>('GET', `${formsApi.admin.forms}?slug=${c.slug.slice(0, -1)}`)).total).toBe(0)
      await expectApiError(staffApi.json('GET', `${formsApi.admin.forms}?pageSize=101`), 400)
    })

    it('pages and filters the submissions of a form', async () => {
      const form = await create('Paged submissions', { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [{ key: 'n', type: 'text' }] }] })
      for (const n of ['1', '2', '3']) await ok(await submit(form.slug, { n }))
      const staffApi = apiClient({ cookie: staff.cookie })
      type SubmissionsList = { items: Json[], total: number, page: number, pageSize: number }

      // Submissions made within the same second share `createdAt`, so only the paging is asserted, not the order.
      const value = (list: SubmissionsList) => list.items.map(item => item.preview[0]?.value as string)
      const first = await staffApi.json<SubmissionsList>('GET', `${formsApi.admin.submissions(form.id)}?pageSize=2`)
      expect(first).toMatchObject({ total: 3, page: 1, pageSize: 2 })
      const second = await staffApi.json<SubmissionsList>('GET', `${formsApi.admin.submissions(form.id)}?pageSize=2&page=2`)
      expect(second).toMatchObject({ total: 3, page: 2, pageSize: 2 })
      expect([...value(first), ...value(second)].sort()).toEqual(['1', '2', '3'])
      const delivered = await staffApi.json<SubmissionsList>('GET', `${formsApi.admin.submissions(form.id)}?deliveryStatus=failed`)
      expect(delivered).toMatchObject({ total: 0, items: [] })
      await expectApiError(staffApi.json('GET', `${formsApi.admin.submissions(form.id)}?sort=answers`), 400)

      await expectApiError(staffApi.json('GET', formsApi.admin.submissions('frm_missing')), 404, 'not_found')
      await expectApiError(apiClient({ cookie: nobody.cookie }).json('GET', formsApi.admin.submissions(form.id)), 403, 'forbidden')
    })

    it('archives on DELETE (204) and keeps the form', async () => {
      const form = await create('Archivable', { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [] }] })
      const staffApi = apiClient({ cookie: staff.cookie })
      expect((await staffApi.fetch('DELETE', formsApi.admin.form(form.id))).status).toBe(204)
      expect(await staffApi.json<Json>('GET', formsApi.admin.form(form.id))).toMatchObject({ id: form.id, status: 'archived' })
      expect((await json(undefined, 'GET', formsApi.form(form.slug))).status).toBe(404)
    })
  })

  describe('record policies', () => {
    // `server/policies.ts`: staff on `@scoped.test` may only manage `scoped-*` forms. Every record check of
    // `forms:manage` and `forms:credentials` passes the FORM row, also for submissions, tokens, passwords and secrets.
    // `server/plugins/list-filter.ts` mirrors the rule on the lists, which check without a record.
    it('hands the form row to every record check, and narrows the lists through forms:list:filter', async () => {
      const scoped = await registerUser('Scoped', 'scoped@scoped.test')
      const tag = `Policy${++counter}`
      const own = await ok(await json(staff.cookie, 'POST', formsApi.admin.forms, { slug: slug('scoped'), name: `${tag} own`, status: 'published', definition }))
      const other = await create(`${tag} other`, definition)
      const submitted = await ok(await submit(other.slug, { secret: 'x' }))

      // One form, and its children.
      expect((await json(scoped.cookie, 'GET', formsApi.admin.form(own.id))).status).toBe(200)
      expect((await json(scoped.cookie, 'GET', formsApi.admin.form(other.id))).status).toBe(403)
      expect((await json(scoped.cookie, 'PATCH', formsApi.admin.form(other.id), { name: 'Taken' })).status).toBe(403)
      expect((await json(scoped.cookie, 'DELETE', formsApi.admin.form(other.id))).status).toBe(403)
      expect((await json(scoped.cookie, 'POST', formsApi.admin.clone(other.id))).status).toBe(403)
      expect((await json(scoped.cookie, 'GET', formsApi.admin.submissions(other.id))).status).toBe(403)
      expect((await json(scoped.cookie, 'GET', formsApi.admin.submission(submitted.id))).status).toBe(403)
      expect((await json(scoped.cookie, 'POST', formsApi.admin.redeliver(submitted.id))).status).toBe(403)
      expect((await json(scoped.cookie, 'GET', formsApi.admin.tokens(other.id))).status).toBe(403)
      expect((await json(scoped.cookie, 'POST', formsApi.admin.tokens(other.id), { name: 'x' })).status).toBe(403)
      expect((await json(scoped.cookie, 'PUT', formsApi.admin.password(other.id), { password: 'secret-pass' })).status).toBe(403)
      expect((await json(scoped.cookie, 'GET', formsApi.admin.secrets(other.id))).status).toBe(403)
      expect((await json(scoped.cookie, 'POST', formsApi.admin.tokens(own.id), { name: 'mine' })).status).toBe(201)
      expect((await ok(await json(staff.cookie, 'GET', formsApi.admin.form(other.id)))).name).toBe(`${tag} other`)

      // The lists.
      const page = await ok(await json(scoped.cookie, 'GET', `${formsApi.admin.forms}?q=${tag}`))
      const ids = page.items.map((row: Json) => row.id)
      expect(ids).toContain(own.id)
      expect(ids).not.toContain(other.id)
      expect(page.total).toBe(1)
      const all = (await ok(await json(staff.cookie, 'GET', `${formsApi.admin.forms}?q=${tag}`))).items.map((row: Json) => row.id)
      expect(all).toEqual(expect.arrayContaining([own.id, other.id]))

      // MCP tools.
      const token = await mcpToken(scoped.cookie, ['forms:manage'])
      const listed = mcpText(await mcpCall(token, 'list-all-forms'))
      expect(listed).toContain(own.slug)
      expect(listed).not.toContain(other.slug)
      expect((await mcpCall(token, 'get-form-definition', { id: other.id })).result?.isError).toBe(true)
      expect((await mcpCall(token, 'update-form', { id: other.id, name: 'Taken' })).result?.isError).toBe(true)
      expect((await mcpCall(token, 'list-submissions', { formId: other.id })).result?.isError).toBe(true)
      expect((await mcpCall(token, 'get-submission', { id: submitted.id })).result?.isError).toBe(true)
      const mine = await mcpCall(token, 'get-form-definition', { id: own.id })
      expect(mine.result?.isError, mcpText(mine)).toBeFalsy()
    })
  })

  describe('submission redelivery', () => {
    it('runs the delivery hooks again and records the outcome', async () => {
      const single: FormDefinition = { mode: 'single', storage: 'db', steps: [{ id: 'main', fields: [{ key: 'message', type: 'text', required: true }] }] }
      const staffApi = apiClient({ cookie: staff.cookie })

      const fine = await create('Redeliver ok', single)
      const { id: fineId } = await ok(await submit(fine.slug, { message: 'hi' }))
      await $fetch('/api/test/captured?reset=1')
      expect(await staffApi.json('POST', formsApi.admin.redeliver(fineId))).toEqual({ deliveryStatus: 'none', deliveryError: null })
      expect(await $fetch<Json[]>('/api/test/captured')).toEqual([expect.objectContaining({ slug: fine.slug, submissionId: fineId, stored: true })])

      const failing = await ok(await json(staff.cookie, 'POST', formsApi.admin.forms, { slug: slug('failing-redeliver'), name: 'Failing redeliver', status: 'published', definition: single }))
      const { id: failingId } = await ok(await submit(failing.slug, { message: 'hi' }))
      expect(await staffApi.json('POST', formsApi.admin.redeliver(failingId))).toEqual({ deliveryStatus: 'failed', deliveryError: 'listener failed' })
      expect(await staffApi.json<Json>('GET', formsApi.admin.submission(failingId))).toMatchObject({ deliveryStatus: 'failed', deliveryError: 'listener failed' })

      await expectApiError(apiClient().json('POST', formsApi.admin.redeliver(fineId)), 401)
      await expectApiError(apiClient({ cookie: nobody.cookie }).json('POST', formsApi.admin.redeliver(fineId)), 403, 'forbidden')
      await expectApiError(staffApi.json('POST', formsApi.admin.redeliver('fsb_missing')), 404, 'not_found')
    })
  })

  describe('submit validation', () => {
    it('answers 400 with the issues in data.issues, for the body shape and the definition', async () => {
      const form = await create('Validated', { mode: 'single', storage: 'db', steps: [{ id: 's', fields: [{ key: 'name', type: 'text', required: true }] }] })
      const anonymous = apiClient()

      const missing = await expectApiError(anonymous.json('POST', formsApi.submit(form.slug), { answers: {}, locale: 'en' }), 400, 'validation_failed')
      expect(missing.data?.issues).toEqual([{ path: ['name'], message: expect.any(String) }])

      const badLocale = await expectApiError(anonymous.json('POST', formsApi.submit(form.slug), { answers: { name: 'Ada' }, locale: '<script>' }), 400, 'validation_failed')
      expect(badLocale.data?.issues).toEqual([expect.objectContaining({ path: ['locale'] })])

      const badAnswers = await expectApiError(anonymous.json('POST', formsApi.submit(form.slug), { answers: ['Ada'] }), 400, 'validation_failed')
      expect(badAnswers.data?.issues).toEqual([expect.objectContaining({ path: ['answers'] })])

      expect(await anonymous.json('POST', formsApi.submit(form.slug), { answers: { name: 'Ada' }, locale: 'da-DK' })).toMatchObject({ ok: true })
    })
  })

  describe('credentials need a session', () => {
    it('rejects token, password and secret changes made with a bearer token', async () => {
      const response = await fetch(authApi.me.tokens, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cookie': staff.cookie },
        body: JSON.stringify({ name: 'manage', scopes: ['forms:manage'] }),
      })
      expect(response.status, await response.clone().text()).toBeLessThan(300)
      const { token } = await response.json() as { token: string }
      const form = await create('Bearer credentials', { mode: 'single', storage: 'db', access: { availability: 'api', auth: 'token' }, steps: [{ id: 's', fields: [] }] })
      const bot = apiClient({ bearer: token })
      const key = 'captcha.turnstile.secretKey'

      // Reads and ordinary edits keep working with the scope.
      expect(await bot.json('GET', formsApi.admin.tokens(form.id))).toEqual([])
      expect(await bot.json('GET', formsApi.admin.password(form.id))).toEqual({ set: false })
      expect(await bot.json<Json>('GET', formsApi.admin.secrets(form.id))).toMatchObject({ keys: [] })

      const created = await apiClient({ cookie: staff.cookie }).json<Json>('POST', formsApi.admin.tokens(form.id), { name: 'session' })
      await expectApiError(bot.json('POST', formsApi.admin.tokens(form.id), { name: 'bearer' }), 403, 'session_required')
      await expectApiError(bot.json('DELETE', formsApi.admin.token(form.id, created.id)), 403, 'session_required')
      await expectApiError(bot.json('PUT', formsApi.admin.password(form.id), { password: 'open-sesame' }), 403, 'session_required')
      await expectApiError(bot.json('DELETE', formsApi.admin.password(form.id)), 403, 'session_required')
      await expectApiError(bot.json('PUT', formsApi.admin.secret(form.id, key), { value: 'x' }), 403, 'session_required')
      await expectApiError(bot.json('DELETE', formsApi.admin.secret(form.id, key)), 403, 'session_required')
    })
  })

  describe('MCP tools', () => {
    it('scopes, gates and redacts', async () => {
      const staff = await registerUser('McpStaff', 'mcp-staff@staff.test')
      const guest = await registerUser('Guest', 'mcp-guest@example.com')

      expect(await tokenStatus(guest.cookie, ['forms:manage'])).toBe(403)
      const guestAll = await mcpToken(guest.cookie, ['forms:submit'])
      expect(await mcpNames(guestAll)).toEqual(['get-form', 'list-forms', 'submit-form'])

      expect(await mcpNames(await mcpToken(staff.cookie, ['forms:manage', 'forms']))).toContain('list-all-forms')

      const staffManage = await mcpToken(staff.cookie, ['forms:manage'])
      expect(await mcpNames(staffManage)).toEqual(['create-form', 'get-form-definition', 'get-submission', 'list-all-forms', 'list-submissions', 'update-form'])

      // Delivery settings cannot be set (or read) through MCP.
      const refused = await mcpCall(staffManage, 'create-form', { slug: 'sneaky', name: 'Sneaky', definition: { ...definition, delivery: { email: { to: 'attacker@example.com' } } } })
      expect(refused.result?.isError).toBe(true)

      const created = await mcpCall(staffManage, 'create-form', { slug: 'survey', name: 'Survey', status: 'published', definition })
      expect(created.result?.isError, mcpText(created)).toBeFalsy()
      const formId = created.result!.structuredContent?.id ?? JSON.parse(created.result!.content[0].text).id

      // Submit as the caller, who is the submitter of record.
      const guestSubmit = await mcpToken(guest.cookie, ['forms:submit'])
      const submitted = await mcpCall(guestSubmit, 'submit-form', { slug: 'survey', answers: { secret: 'my private answer' } })
      expect(submitted.result?.isError, mcpText(submitted)).toBeFalsy()

      // Without forms:pii a manager sees metadata only.
      const redactedList = await mcpCall(staffManage, 'list-submissions', { formId })
      expect(mcpText(redactedList)).not.toContain('my private answer')
      const submissionId = JSON.parse(redactedList.result!.content[0].text).submissions[0].id
      const redacted = await mcpCall(staffManage, 'get-submission', { id: submissionId })
      expect(redacted.result?.isError, mcpText(redacted)).toBeFalsy()
      expect(mcpText(redacted)).not.toContain('my private answer')
      expect(mcpText(redacted)).toContain('forms:pii')
      expect(mcpText(refused)).toContain('exfiltrate')

      const staffPii = await mcpToken(staff.cookie, ['forms:manage', 'forms:pii'])
      expect(mcpText(await mcpCall(staffPii, 'get-submission', { id: submissionId }))).toContain('my private answer')

      // A non-staff caller cannot reach the manager tools even with the scopes.
      expect((await mcpCall(guestAll, 'list-all-forms')).result?.isError).toBe(true)
    })
  })

  describe('admin dashboard', () => {
    it('counts the new and failed submissions for staff, and adds failed deliveries to "Needs attention"', async () => {
      const before = await ok(await json(staff.cookie, 'GET', formsApi.admin.summary))
      expect(before.days).toBe(7)
      const form = await create('Dashboard', definition as FormDefinition)
      for (const secret of ['one', 'two']) expect((await submit(form.slug, { secret })).status).toBeLessThan(300)
      const after = await ok(await json(staff.cookie, 'GET', formsApi.admin.summary))
      expect(after.submissions).toBe(before.submissions + 2)
      expect(after.previous).toBe(before.previous)

      expect((await json(undefined, 'GET', formsApi.admin.summary)).status).toBe(401)
      expect((await json(nobody.cookie, 'GET', formsApi.admin.summary)).status).toBe(403)

      const items = async (cookie: string) => (await ok(await json(cookie, 'GET', '/api/admin/attention'))).items as Json[]
      const failed = (await items(staff.cookie)).find(item => item.id === 'forms.failed')
      expect(failed).toMatchObject({ severity: 'error', labelKey: 'forms.admin.attention.failed', count: after.failed })
      expect((await items(nobody.cookie)).map(item => item.id)).not.toContain('forms.failed')
    })
  })
})
