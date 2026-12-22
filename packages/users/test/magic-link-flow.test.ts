import { fileURLToPath } from 'node:url'
import { readFile, rm } from 'node:fs/promises'
import { afterAll, describe, it, expect } from 'vitest'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { authApi } from '@frigear-nu/auth/api'
import { usersApi } from '../src/runtime/utils/api'

const fixture = fileURLToPath(new URL('./fixtures/magic-link-db', import.meta.url))
const dataDir = `${fixture}/.data`
const mailFile = `${dataDir}/mails.jsonl`
// Just past the fixture's `magicLink.cooldown` (3s).
const cooldownMs = 3200

type Mail = { to: string, subject: string, text: string }

async function sentMails(): Promise<Mail[]> {
  const raw = await readFile(mailFile, 'utf8').catch(() => '')
  return raw.split('\n').filter(Boolean).map(line => JSON.parse(line))
}

async function latestLink(to: string) {
  const mail = (await sentMails()).reverse().find(m => m.to === to)
  if (!mail) throw new Error(`No mail to ${to}`)
  const url = new URL(mail.text.match(/https?:\/\/\S+/)![0])
  return { path: url.pathname + url.search, code: url.searchParams.get('code')! }
}

const post = (path: string, body: unknown) => fetch(path, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

describe('magic links & email verification (database)', async () => {
  await rm(dataDir, { recursive: true, force: true })
  process.env.TEST_MAIL_FILE = mailFile
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({ rootDir: fixture, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

  const credentials = { name: 'Ada', email: 'ada@example.com', password: 'supersecret123' }

  it('registering requires verification: no session and no login until the emailed link was followed', async () => {
    const register = await post(authApi.register, credentials)
    expect(register.status, await register.clone().text()).toBe(201)
    expect(await register.json()).toMatchObject({ verificationRequired: true })
    expect(register.headers.get('set-cookie')).toBeNull()

    const login = await post(authApi.login, { email: credentials.email, password: credentials.password })
    expect(login.status).toBe(403)

    const { path, code } = await latestLink(credentials.email)
    expect(path).toMatch(/^\/auth\/magic-link\?code=/)

    // Opening the link (a mail scanner, a link preview) neither signs in nor uses it up.
    const opened = await fetch(path, { redirect: 'manual' })
    expect(opened.headers.get('set-cookie')).toBeNull()
    expect((await post(authApi.login, { email: credentials.email, password: credentials.password })).status).toBe(403)

    const confirmed = await post(authApi.magicLinkConfirm, { code })
    expect(confirmed.status, await confirmed.clone().text()).toBe(200)
    expect(await confirmed.json()).toEqual({ redirect: '/' })
    expect(confirmed.headers.get('set-cookie')).toContain('nuxt-auth-session')

    const verified = await post(authApi.login, { email: credentials.email, password: credentials.password })
    expect(verified.status, await verified.clone().text()).toBe(200)
  })

  it('a sign-in link to an account never verified clears the password set at registration', async () => {
    // Someone registers an address they do not own; its owner later signs in with a link they asked for themselves.
    const squatted = { name: 'Squatter', email: 'owner@example.com', password: 'squatterpass123' }
    expect((await post(authApi.register, squatted)).status).toBe(201)
    await new Promise(resolve => setTimeout(resolve, cooldownMs))
    expect((await post(authApi.magicLink, { email: squatted.email })).status).toBe(200)
    const confirmed = await post(authApi.magicLinkConfirm, { code: (await latestLink(squatted.email)).code })
    expect(confirmed.status, await confirmed.clone().text()).toBe(200)

    const login = await post(authApi.login, { email: squatted.email, password: squatted.password })
    expect(login.status).toBe(401)
  })

  it('voids a sign-in link sent to the old address when the email changes', async () => {
    expect((await post(authApi.register, { name: 'Grace', email: 'grace@example.com', password: 'supersecret123' })).status).toBe(201)
    const verified = await post(authApi.magicLinkConfirm, { code: (await latestLink('grace@example.com')).code })
    expect(verified.status, await verified.clone().text()).toBe(200)
    const cookie = verified.headers.get('set-cookie')!.split(';')[0]!

    await new Promise(resolve => setTimeout(resolve, cooldownMs))
    expect((await post(authApi.magicLink, { email: 'grace@example.com' })).status).toBe(200)
    const { code } = await latestLink('grace@example.com')

    const changed = await fetch(usersApi.me.email, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ email: 'grace-new@example.com' }),
    })
    expect(changed.status, await changed.clone().text()).toBe(200)
    expect(await changed.json()).toMatchObject({ verificationRequired: false })

    const used = await post(authApi.magicLinkConfirm, { code })
    expect(used.status).toBe(400)
    expect(used.headers.get('set-cookie')).toBeNull()
  })

  it('shows a signed-in user the site in their saved language, before anything renders', async () => {
    const login = await post(authApi.login, { email: credentials.email, password: credentials.password })
    let cookie = login.headers.get('set-cookie')!.split(';')[0]!
    const open = async (path: string, headers: Record<string, string> = { cookie }) => {
      const response = await fetch(path, { redirect: 'manual', headers })
      return [response.status, response.headers.get('location')]
    }
    const save = async (locale: string) => {
      const saved = await fetch(usersApi.me.locale, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ locale }),
      })
      expect(saved.status, await saved.clone().text()).toBe(200)
      cookie = saved.headers.get('set-cookie')!.split(';')[0]!
    }

    await save('en')
    expect(await open('/hello-world?a=1')).toEqual([302, '/en/hello-world?a=1'])
    expect(await open('/en/hello-world')).toEqual([200, null])
    expect(await open('/hello-world', {})).toEqual([200, null])
    expect((await open('/api/_auth/session'))[0]).toBe(200)

    await save('da')
    expect(await open('/hello-world')).toEqual([200, null])
    expect(await open('/en/hello-world')).toEqual([200, null])
  })

  it('a link works once', async () => {
    const { code } = await latestLink(credentials.email)
    const replay = await post(authApi.magicLinkConfirm, { code })
    expect(replay.status).toBe(400)
    expect(replay.headers.get('set-cookie')).toBeNull()
  })

  it('answers the same for unknown addresses and sends nothing', async () => {
    const before = (await sentMails()).length
    const unknown = await post(authApi.magicLink, { email: 'nobody@example.com' })
    expect(unknown.status).toBe(200)
    expect(await unknown.json()).toEqual({ ok: true })
    expect((await sentMails()).length).toBe(before)
  })

  it('does not re-send within the cooldown, then follows an internal redirect once it passed', async () => {
    // Start the cooldown here rather than relying on the registration link, which a slow runner may have issued
    // longer ago than the fixture's cooldown (3s).
    await new Promise(resolve => setTimeout(resolve, cooldownMs))
    const before = (await sentMails()).length
    expect((await post(authApi.magicLink, { email: credentials.email })).status).toBe(200)
    expect((await sentMails()).length).toBe(before + 1)

    // Asking again right away sends nothing.
    expect((await post(authApi.magicLink, { email: credentials.email })).status).toBe(200)
    expect((await sentMails()).length).toBe(before + 1)

    await new Promise(resolve => setTimeout(resolve, cooldownMs))
    expect((await post(authApi.magicLink, { email: credentials.email, redirect: '/account' })).status).toBe(200)
    expect((await sentMails()).length).toBe(before + 2)
    expect(await (await post(authApi.magicLinkConfirm, { code: (await latestLink(credentials.email)).code })).json()).toEqual({ redirect: '/account' })

    await new Promise(resolve => setTimeout(resolve, cooldownMs))
    await post(authApi.magicLink, { email: credentials.email, redirect: 'https://evil.example/' })
    expect(await (await post(authApi.magicLinkConfirm, { code: (await latestLink(credentials.email)).code })).json()).toEqual({ redirect: '/' })
  })
})
