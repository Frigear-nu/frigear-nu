import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { apiClient, expectApiError } from '@frigear-nu/module-kit/testing'
import { campaignsAccess } from '../src/runtime/access'
import { campaignsApi } from '../src/runtime/utils/api'
import type { CampaignAddAccountsPreviewDto, CampaignAddAccountsResultDto, CampaignDeliveryDto, CampaignDto, CampaignOwnerCampaignsDto, CampaignListDto, CampaignMySubscriptionsDto, CampaignPreviewDto, CampaignSignupListDto, CampaignStatsDto, CampaignSubscriberDto, CampaignSubscriptionResultDto, CampaignUserLookupDto } from '../src/types'
import { BROWSER_UA, createToken, deliveryTokenOf, emailsTo, getDeliveries, getMessages, getSubscriptions, registerUser, runDeliver, subscriptionOf, tokenOf, verifyEmail, withServerEnv } from './helpers'
import type { Session } from './helpers'

type Page<T> = { items: T[], total: number, page: number, pageSize: number }

const as = (session?: Session) => apiClient({ cookie: session?.cookie })
const bearer = (token: string) => apiClient({ bearer: token })
const anonymous = apiClient()
let counter = 0
const address = (name = 'reader') => `${name}${++counter}@reader.test`

describe('campaigns (authenticated, database-backed)', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/authenticated', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/authenticated/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))

  await setup({ rootDir, dev: true, serverStartTimeout: 240_000, setupTimeout: 300_000 })

  let admin: Session
  let manager: Session
  let wild: Session
  let member: Session
  let news: CampaignListDto
  let instant: CampaignListDto
  let hidden: CampaignListDto

  beforeAll(async () => {
    admin = await registerUser('Admin', 'admin.test')
    manager = await registerUser('Manager', 'manager.test')
    wild = await registerUser('Wild', 'wild.test')
    member = await registerUser('Member')
    news = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, {
      slug: 'news',
      name: { da: 'Nyheder', en: 'News' },
      channels: ['email', 'sms'],
      consentText: { da: 'Ja tak', en: 'Yes please' },
    })
    instant = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'instant', name: 'Instant', doubleOptIn: false })
    hidden = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'hidden', name: 'Hidden', public: false })
  })

  describe('lists (staff)', () => {
    it('creates lists with their defaults and empty counts', () => {
      expect(news).toMatchObject({ slug: 'news', channels: ['email', 'sms'], doubleOptIn: true, public: true, consentVersion: 1 })
      expect(news.id).toMatch(/^cml_[0-9a-f]{32}$/)
      expect(news.counts.email).toEqual({ active: 0, pending: 0, unsubscribed: 0 })
      expect(instant).toMatchObject({ channels: ['email'], doubleOptIn: false })
    })

    it('refuses a slug that is taken', async () => {
      await expectApiError(as(admin).fetch('POST', campaignsApi.admin.lists, { slug: 'news', name: 'Again' }), 409, 'conflict')
    })

    it('bumps the consent version when the consent text changes, and only then', async () => {
      const draft = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'draft', name: 'Draft', consentText: 'One' })
      const renamed = await as(admin).json<CampaignListDto>('PATCH', campaignsApi.admin.list(draft.id), { name: 'Draft 2', consentText: 'One' })
      expect(renamed.consentVersion).toBe(1)
      const changed = await as(admin).json<CampaignListDto>('PATCH', campaignsApi.admin.list(draft.id), { consentText: 'Two' })
      expect(changed.consentVersion).toBe(2)
      await expectApiError(as(admin).fetch('PATCH', campaignsApi.admin.list(draft.id), { slug: 'news' }), 409, 'conflict')
      const removed = await as(admin).fetch('DELETE', campaignsApi.admin.list(draft.id))
      expect(removed.status).toBe(204)
      await expectApiError(as(admin).fetch('GET', campaignsApi.admin.list(draft.id)), 404, 'not_found')
    })
  })

  describe('signup with double opt-in', () => {
    it('sends a confirmation, which confirms on POST only, once', async () => {
      const email = address()
      const answer = await anonymous.json('POST', campaignsApi.subscribe('news'), { email: email.toUpperCase(), name: 'Kari', consent: true, locale: 'da', channels: ['email'] })
      expect(answer).toEqual({ confirm: true })

      const pending = await subscriptionOf(news.id, email)
      expect(pending?.subscription).toMatchObject({ status: 'pending', source: 'form', consentVersion: 1, channel: 'email', confirmedAt: null })
      expect(pending?.subscription.id).toMatch(/^cms_[0-9a-f]{32}$/)
      expect(pending?.subscription.ipHash).toMatch(/^[0-9a-f]{64}$/)
      expect(pending?.contact).toMatchObject({ email, name: 'Kari', locale: 'da' })

      const [mail] = await emailsTo(email)
      expect(mail?.template?.name).toBe('campaigns-confirm')
      expect(mail?.subject).toBe('Bekræft din tilmelding til Nyheder')
      const confirmUrl = mail!.template!.props.confirmUrl!
      expect(confirmUrl).toContain('/subscriptions/confirm?token=')
      // Rendered from the template, with the confirmation link and the unsubscribe link in the footer.
      expect(mail!.body).toContain(confirmUrl)
      expect(mail!.body).toContain(mail!.template!.props.unsubscribeUrl!)
      const token = tokenOf(confirmUrl)
      // Only the hash is stored.
      expect(JSON.stringify(pending)).not.toContain(token)

      // A link scanner opening the page confirms nothing.
      const page = await fetch(new URL(confirmUrl).pathname + new URL(confirmUrl).search)
      expect(page.status).toBe(200)
      expect((await subscriptionOf(news.id, email))?.subscription.status).toBe('pending')

      const confirmed = await anonymous.json<CampaignSubscriptionResultDto>('POST', campaignsApi.confirm(token))
      expect(confirmed).toEqual({ list: { slug: 'news', name: { da: 'Nyheder', en: 'News' } }, channel: 'email', status: 'active' })
      const active = await subscriptionOf(news.id, email)
      expect(active?.subscription).toMatchObject({ status: 'active', confirmTokenHash: null })
      expect(active?.subscription.confirmedAt).toBeTruthy()

      await expectApiError(anonymous.fetch('POST', campaignsApi.confirm(token)), 400, 'invalid_token')
      await expectApiError(anonymous.fetch('POST', campaignsApi.confirm('not-a-token')), 400, 'invalid_token')
    })

    it('answers the same for a known and an unknown address, and does not email a subscriber again', async () => {
      const known = address('known')
      await anonymous.json('POST', campaignsApi.subscribe('news'), { email: known, consent: true })
      const [first] = await emailsTo(known)
      await anonymous.json('POST', campaignsApi.confirm(tokenOf(first!.template!.props.confirmUrl)))

      const forKnown = await anonymous.fetch('POST', campaignsApi.subscribe('news'), { email: known, consent: true })
      const forUnknown = await anonymous.fetch('POST', campaignsApi.subscribe('news'), { email: address('unknown'), consent: true })
      expect(forKnown.status).toBe(forUnknown.status)
      expect(await forKnown.text()).toBe(await forUnknown.text())
      expect(await emailsTo(known)).toHaveLength(1)
      expect((await subscriptionOf(news.id, known))?.subscription.status).toBe('active')
    })

    it('sends a pending confirmation again only after the pause', async () => {
      const email = address('twice')
      await anonymous.json('POST', campaignsApi.subscribe('news'), { email, consent: true })
      await anonymous.json('POST', campaignsApi.subscribe('news'), { email, consent: true })
      expect(await emailsTo(email)).toHaveLength(1)
      await withServerEnv('NUXT_CAMPAIGNS_RESEND_AFTER_SECONDS', '0', async () => {
        await anonymous.json('POST', campaignsApi.subscribe('news'), { email, consent: true })
      })
      const mails = await emailsTo(email)
      expect(mails).toHaveLength(2)
      // The first link stopped working when the second went out.
      await expectApiError(anonymous.fetch('POST', campaignsApi.confirm(tokenOf(mails[0]!.template!.props.confirmUrl))), 400, 'invalid_token')
      await anonymous.json('POST', campaignsApi.confirm(tokenOf(mails[1]!.template!.props.confirmUrl)))
    })

    it('confirms by SMS for a phone number', async () => {
      const answer = await anonymous.json('POST', campaignsApi.subscribe('news'), { phone: '+45 20 30 40 50', consent: true, locale: 'en' })
      expect(answer).toEqual({ confirm: true })
      const text = (await getMessages()).texts.find(entry => entry.to === '+4520304050')
      expect(text?.body).toMatch(/^Confirm your subscription to News: http/)
      const url = text!.body.split(': ')[1]!
      const confirmed = await anonymous.json<CampaignSubscriptionResultDto>('POST', campaignsApi.confirm(tokenOf(url)))
      expect(confirmed).toMatchObject({ channel: 'sms', status: 'active' })
    })

    it('refuses no consent, a missing address and a channel the list does not have', async () => {
      await expectApiError(anonymous.fetch('POST', campaignsApi.subscribe('news'), { email: address() }), 400)
      await expectApiError(anonymous.fetch('POST', campaignsApi.subscribe('news'), { consent: true }), 400)
      await expectApiError(anonymous.fetch('POST', campaignsApi.subscribe('instant'), { phone: '+4511223344', consent: true }), 400, 'bad_request')
    })
  })

  describe('signup without double opt-in, and other cases', () => {
    it('activates at once and sends nothing', async () => {
      const email = address('instant')
      expect(await anonymous.json('POST', campaignsApi.subscribe('instant'), { email, consent: true })).toEqual({ confirm: false })
      const row = await subscriptionOf(instant.id, email)
      expect(row?.subscription).toMatchObject({ status: 'active', source: 'form' })
      expect(row?.subscription.confirmedAt).toBeTruthy()
      expect(await emailsTo(email)).toHaveLength(0)
    })

    it('does not show or sign up for a list that is not public', async () => {
      await expectApiError(anonymous.fetch('GET', campaignsApi.list('hidden')), 404, 'not_found')
      await expectApiError(anonymous.fetch('POST', campaignsApi.subscribe('hidden'), { email: address(), consent: true }), 404, 'not_found')
      const list = await anonymous.json<Record<string, unknown>>('GET', campaignsApi.list('news'))
      expect(list).toMatchObject({ slug: 'news', consentText: { da: 'Ja tak', en: 'Yes please' }, consentVersion: 1 })
      expect(list).not.toHaveProperty('counts')
    })

    it('answers a filled honeypot as usual and stores nothing', async () => {
      const email = address('bot')
      expect(await anonymous.json('POST', campaignsApi.subscribe('news'), { email, consent: true, website: 'https://spam.test' })).toEqual({ confirm: true })
      expect(await subscriptionOf(news.id, email)).toBeUndefined()
      expect(await emailsTo(email)).toHaveLength(0)
    })

    it('redirects a plain HTML form post to the confirm page', async () => {
      const email = address('form')
      const response = await fetch(campaignsApi.subscribe('news'), {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ email, name: 'Ola', consent: 'on', website: '' }).toString(),
        redirect: 'manual',
      })
      expect(response.status).toBe(303)
      expect(response.headers.get('location')).toMatch(/\/subscriptions\/confirm\?subscribed=news&confirm=1$/)
      expect((await subscriptionOf(news.id, email))?.subscription.status).toBe('pending')
    })

    it('allows CORS for the configured origins only', async () => {
      const preflight = await fetch(campaignsApi.subscribe('news'), { method: 'OPTIONS', headers: { 'origin': 'https://partner.test', 'access-control-request-method': 'POST' } })
      expect(preflight.status).toBe(204)
      expect(preflight.headers.get('access-control-allow-origin')).toBe('https://partner.test')
      expect(preflight.headers.get('access-control-allow-credentials')).toBeNull()
      const other = await fetch(campaignsApi.subscribe('news'), { method: 'POST', headers: { 'origin': 'https://evil.test', 'content-type': 'application/json' }, body: JSON.stringify({ email: address(), consent: true }) })
      expect(other.headers.get('access-control-allow-origin')).toBeNull()
    })

    it('rate limits signups per client and list', async () => {
      await withServerEnv('NUXT_CAMPAIGNS_RATE_LIMIT', '1', async () => {
        const list = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'limited', name: 'Limited' })
        await anonymous.json('POST', campaignsApi.subscribe(list.slug), { email: address(), consent: true })
        await expectApiError(anonymous.fetch('POST', campaignsApi.subscribe(list.slug), { email: address(), consent: true }), 429, 'rate_limited')
      })
    })
  })

  describe('unsubscribe', () => {
    it('unsubscribes with the signed token on POST, never on GET', async () => {
      const email = address('leaver')
      await anonymous.json('POST', campaignsApi.subscribe('news'), { email, consent: true })
      const [mail] = await emailsTo(email)
      await anonymous.json('POST', campaignsApi.confirm(tokenOf(mail!.template!.props.confirmUrl)))
      const token = tokenOf(mail!.template!.props.unsubscribeUrl)
      const subscription = await subscriptionOf(news.id, email)
      expect(token.startsWith(`${subscription!.subscription.id}.`)).toBe(true)

      // A GET of the API route or the page changes nothing.
      const get = await fetch(campaignsApi.unsubscribe(token))
      expect(get.status).toBeGreaterThanOrEqual(400)
      const page = await fetch(`/subscriptions/unsubscribe?token=${encodeURIComponent(token)}`)
      expect(page.status).toBe(200)
      expect((await subscriptionOf(news.id, email))?.subscription.status).toBe('active')

      // RFC 8058: the mail provider posts `List-Unsubscribe=One-Click` as a form.
      const response = await fetch(campaignsApi.unsubscribe(token), {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'List-Unsubscribe=One-Click',
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ list: { slug: 'news' }, channel: 'email', status: 'unsubscribed' })
      const row = await subscriptionOf(news.id, email)
      expect(row?.subscription.status).toBe('unsubscribed')
      expect(row?.subscription.unsubscribedAt).toBeTruthy()
      // Again: no change, no error.
      expect(await anonymous.json('POST', campaignsApi.unsubscribe(token))).toMatchObject({ status: 'unsubscribed' })
    })

    it('refuses a token it did not sign', async () => {
      const [row] = await getSubscriptions()
      const id = row!.subscription.id as string
      await expectApiError(anonymous.fetch('POST', campaignsApi.unsubscribe(`${id}.${'A'.repeat(43)}`)), 400, 'invalid_token')
      await expectApiError(anonymous.fetch('POST', campaignsApi.unsubscribe('garbage')), 400, 'invalid_token')
    })

    it('a pending subscription unsubscribed from the confirmation cannot be confirmed any more', async () => {
      const email = address('notme')
      await anonymous.json('POST', campaignsApi.subscribe('news'), { email, consent: true })
      const [mail] = await emailsTo(email)
      await anonymous.json('POST', campaignsApi.unsubscribe(tokenOf(mail!.template!.props.unsubscribeUrl)))
      await expectApiError(anonymous.fetch('POST', campaignsApi.confirm(tokenOf(mail!.template!.props.confirmUrl))), 400, 'invalid_token')
    })
  })

  describe('the signed-in user\'s subscriptions', () => {
    it('needs a signed-in user', async () => {
      await expectApiError(anonymous.fetch('GET', campaignsApi.me.subscriptions), 401)
    })

    it('links the contact by verified email only', async () => {
      const user = await registerUser('Reader')
      await anonymous.json('POST', campaignsApi.subscribe('news'), { email: user.email, consent: true })
      const [mail] = await emailsTo(user.email)
      await anonymous.json('POST', campaignsApi.confirm(tokenOf(mail!.template!.props.confirmUrl)))

      const before = await as(user).json<CampaignMySubscriptionsDto>('GET', campaignsApi.me.subscriptions)
      expect(before.emailVerified).toBe(false)
      expect(before.lists.find(list => list.slug === 'news')?.subscriptions).toEqual({})
      expect(before.lists.map(list => list.slug)).not.toContain('hidden')

      await verifyEmail(user.id)
      const after = await as(user).json<CampaignMySubscriptionsDto>('GET', campaignsApi.me.subscriptions)
      expect(after.emailVerified).toBe(true)
      expect(after.lists.find(list => list.slug === 'news')?.subscriptions).toEqual({ email: 'active' })
      expect((await subscriptionOf(news.id, user.email))?.contact.userId).toBe(user.id)

      // Off, then on again: active at once for a verified address, without an email.
      const off = await as(user).json<CampaignMySubscriptionsDto>('PATCH', campaignsApi.me.subscriptions, { lists: { [news.id]: { email: false } } })
      expect(off.lists.find(list => list.slug === 'news')?.subscriptions).toEqual({ email: 'unsubscribed' })
      const on = await as(user).json<CampaignMySubscriptionsDto>('PATCH', campaignsApi.me.subscriptions, { lists: { [news.id]: { email: true } } })
      expect(on.lists.find(list => list.slug === 'news')?.subscriptions).toEqual({ email: 'active' })
      expect((await subscriptionOf(news.id, user.email))?.subscription.source).toBe('account')
      expect(await emailsTo(user.email)).toHaveLength(1)
    })

    it('asks an unverified address to confirm first', async () => {
      const user = await registerUser('Fresh')
      const result = await as(user).json<CampaignMySubscriptionsDto>('PATCH', campaignsApi.me.subscriptions, { lists: { [news.id]: { email: true } } })
      expect(result.lists.find(list => list.slug === 'news')?.subscriptions).toEqual({ email: 'pending' })
      const [mail] = await emailsTo(user.email)
      expect(mail?.template?.name).toBe('campaigns-confirm')
    })

    it('refuses SMS signups, lists it may not see and unknown lists', async () => {
      await expectApiError(as(member).fetch('PATCH', campaignsApi.me.subscriptions, { lists: { [news.id]: { sms: true } } }), 400, 'validation_failed')
      await expectApiError(as(member).fetch('PATCH', campaignsApi.me.subscriptions, { lists: { [hidden.id]: { email: true } } }), 400, 'validation_failed')
      await expectApiError(as(member).fetch('PATCH', campaignsApi.me.subscriptions, { lists: { cml_unknown: { email: true } } }), 400, 'validation_failed')
    })

    it('works with a token given `campaigns:subscriptions`, and not without', async () => {
      const allowed = await createToken(member.cookie, [campaignsAccess.permissions.subscriptions])
      const mine = await bearer(allowed).json<CampaignMySubscriptionsDto>('GET', campaignsApi.me.subscriptions)
      expect(mine.lists.length).toBeGreaterThan(0)
      const other = await createToken(admin.cookie, [campaignsAccess.permissions.manage])
      await expectApiError(bearer(other).fetch('GET', campaignsApi.me.subscriptions), 403, 'insufficient_scope')
    })
  })

  describe('access to the staff routes', () => {
    it('needs a session or token with `campaigns:manage`', async () => {
      await expectApiError(anonymous.fetch('GET', campaignsApi.admin.lists), 401)
      await expectApiError(as(member).fetch('GET', campaignsApi.admin.lists), 403, 'forbidden')
      await expectApiError(as(member).fetch('POST', campaignsApi.admin.lists, { slug: 'nope', name: 'Nope' }), 403, 'forbidden')
      await expectApiError(as(member).fetch('GET', campaignsApi.admin.subscribers(news.id)), 403, 'forbidden')
      const lists = await as(manager).json<CampaignListDto[]>('GET', campaignsApi.admin.lists)
      expect(lists.map(list => list.slug)).toEqual(expect.arrayContaining(['news', 'instant', 'hidden']))
      expect(lists.find(list => list.slug === 'news')!.counts.email.active).toBeGreaterThan(0)
    })

    it('shows addresses only with `campaigns:pii`, which `campaigns:*` does not reach', async () => {
      const withPii = await as(admin).json<Page<CampaignSubscriberDto>>('GET', campaignsApi.admin.subscribers(news.id))
      expect(withPii.total).toBeGreaterThan(0)
      expect(withPii.items.some(item => item.contact.email?.endsWith('@reader.test'))).toBe(true)

      for (const session of [manager, wild]) {
        const page = await as(session).json<Page<CampaignSubscriberDto>>('GET', campaignsApi.admin.subscribers(news.id))
        expect(page.total).toBe(withPii.total)
        for (const item of page.items) {
          expect(item.contact).not.toHaveProperty('email')
          expect(item.contact).not.toHaveProperty('phone')
        }
      }
      // Without the address, a search cannot find it either.
      const search = encodeURIComponent('reader.test')
      expect((await as(manager).json<Page<CampaignSubscriberDto>>('GET', `${campaignsApi.admin.subscribers(news.id)}?q=${search}`)).total).toBe(0)
      expect((await as(admin).json<Page<CampaignSubscriberDto>>('GET', `${campaignsApi.admin.subscribers(news.id)}?q=${search}`)).total).toBeGreaterThan(0)
    })

    it('filters subscribers by status', async () => {
      const page = await as(admin).json<Page<CampaignSubscriberDto>>('GET', `${campaignsApi.admin.subscribers(news.id)}?status=unsubscribed`)
      expect(page.total).toBeGreaterThan(0)
      expect(page.items.every(item => item.status === 'unsubscribed')).toBe(true)
    })

    it('takes a token with the permission, without the addresses unless it has `campaigns:pii` too', async () => {
      const manage = await createToken(admin.cookie, [campaignsAccess.permissions.manage])
      expect((await bearer(manage).json<CampaignListDto[]>('GET', campaignsApi.admin.lists)).length).toBeGreaterThan(0)
      const page = await bearer(manage).json<Page<CampaignSubscriberDto>>('GET', campaignsApi.admin.subscribers(news.id))
      expect(page.items[0]!.contact).not.toHaveProperty('email')
      const pii = await createToken(admin.cookie, [campaignsAccess.permissions.manage, campaignsAccess.permissions.pii])
      const full = await bearer(pii).json<Page<CampaignSubscriberDto>>('GET', campaignsApi.admin.subscribers(news.id))
      expect(full.items.some(item => typeof item.contact.email === 'string' || typeof item.contact.phone === 'string')).toBe(true)

      const noScope = await createToken(admin.cookie, [campaignsAccess.permissions.subscriptions])
      await expectApiError(bearer(noScope).fetch('GET', campaignsApi.admin.lists), 403, 'insufficient_scope')
    })

    it('answers 401/403 before 404', async () => {
      await expectApiError(anonymous.fetch('GET', campaignsApi.admin.list('cml_missing')), 401)
      await expectApiError(as(member).fetch('GET', campaignsApi.admin.list('cml_missing')), 403)
      await expectApiError(as(admin).fetch('GET', campaignsApi.admin.list('cml_missing')), 404, 'not_found')
    })

    it('renders the staff, account and public pages, and the signup component', async () => {
      for (const path of ['/admin/campaigns/lists', `/admin/campaigns/lists/${news.id}`, '/account/subscriptions', '/signup', '/subscriptions/confirm?subscribed=news&confirm=1']) {
        const response = await fetch(path, { headers: { cookie: admin.cookie } })
        const html = await response.text()
        expect(response.status, `${path}: ${html.slice(0, 3000)}`).toBe(200)
        expect(html, path).toContain('<div')
      }
    })
  })

  describe('campaigns', () => {
    let sender: Session
    let weekly: CampaignListDto
    const readerA = `${'weekly-a'}@reader.test`
    const readerB = `${'weekly-b'}@reader.test`

    /** Runs the deliver task until the campaign is sent (a pass also starts right after "send now"). */
    async function deliverAll(id: string): Promise<CampaignStatsDto> {
      for (let run = 0; run < 10; run++) {
        await runDeliver()
        const stats = await as(admin).json<CampaignStatsDto>('GET', campaignsApi.admin.stats(id))
        if (stats.status === 'sent') return stats
      }
      throw new Error(`campaign ${id} was not sent`)
    }

    /** A sent 'Weekly issue' email campaign to lists, picked by name: the list order is not the order they were sent. */
    async function sentWeeklyIssue(): Promise<CampaignDto | undefined> {
      const { items } = await as(admin).json<{ items: CampaignDto[] }>('GET', `${campaignsApi.admin.campaigns}?status=sent&kind=lists&pageSize=100`)
      return items.find(item => item.name === 'Weekly issue' && item.channels.includes('email'))
    }

    const toListsInput = (extra: Record<string, unknown> = {}) => ({
      kind: 'lists',
      name: 'Weekly issue',
      channels: ['email'],
      audience: { listIds: [weekly.id] },
      content: {
        email: {
          subject: { da: 'Ugens nyt', en: 'This week' },
          body: { en: 'Read [the story](https://example.org/story?x=1) or jump to [the top](#top), or write to [us](mailto:news@example.org).' },
        },
      },
      ...extra,
    })

    it('sets up a list with two subscribers and a sender', async () => {
      sender = await registerUser('Sender', 'sender.test')
      weekly = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'weekly', name: 'Weekly', doubleOptIn: false })
      for (const email of [readerA, readerB]) await anonymous.json('POST', campaignsApi.subscribe('weekly'), { email, consent: true, locale: 'en' })
      expect((await subscriptionOf(weekly.id, readerB))?.subscription.status).toBe('active')
    })

    it('creates a draft, previews its audience and refuses changes once sent', async () => {
      const draft = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, toListsInput({ name: 'Draft only' }))
      expect(draft).toMatchObject({ status: 'draft', kind: 'lists', trackClicks: true, trackOpens: false, important: false })
      expect(draft.id).toMatch(/^cmp_[0-9a-f]{32}$/)
      expect(await as(admin).json<CampaignPreviewDto>('GET', campaignsApi.admin.preview(draft.id))).toEqual({ recipients: 2, channels: { email: 2 } })
      const renamed = await as(admin).json<CampaignDto>('PATCH', campaignsApi.admin.campaign(draft.id), { name: 'Renamed' })
      expect(renamed.name).toBe('Renamed')
      // Not ready: push on a campaign to lists.
      await expectApiError(as(admin).fetch('PATCH', campaignsApi.admin.campaign(draft.id), { channels: ['push'] }).then(async (response) => {
        expect(response.status).toBe(200)
        return as(admin).fetch('POST', campaignsApi.admin.send(draft.id))
      }), 400, 'validation_failed')
      expect((await as(admin).fetch('DELETE', campaignsApi.admin.campaign(draft.id))).status).toBe(204)
      await expectApiError(as(admin).fetch('GET', campaignsApi.admin.campaign(draft.id)), 404, 'not_found')
      await expectApiError(as(admin).fetch('POST', campaignsApi.admin.campaigns, toListsInput({ audience: { listIds: ['cml_missing'] } })), 400, 'validation_failed')
    })

    it('filters the campaigns by the list they go to', async () => {
      const other = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'other-list', name: 'Other', doubleOptIn: false })
      const toWeekly = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, toListsInput({ name: 'To weekly' }))
      const toBoth = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, toListsInput({ name: 'To both', audience: { listIds: [other.id, weekly.id] } }))
      const toOther = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, toListsInput({ name: 'To other', audience: { listIds: [other.id] } }))
      const ids = async (listId: string) => (await as(admin).json<{ items: CampaignDto[] }>('GET', `${campaignsApi.admin.campaigns}?listId=${listId}&pageSize=100`)).items.map(item => item.id)
      expect(await ids(other.id)).toEqual(expect.arrayContaining([toBoth.id, toOther.id]))
      expect(await ids(other.id)).not.toContain(toWeekly.id)
      expect(await ids(weekly.id)).toEqual(expect.arrayContaining([toWeekly.id, toBoth.id]))
      expect(await ids(weekly.id)).not.toContain(toOther.id)
      await expectApiError(as(admin).fetch('GET', `${campaignsApi.admin.campaigns}?listId=${encodeURIComponent('%')}`), 400)
      for (const campaign of [toWeekly, toBoth, toOther]) await as(admin).fetch('DELETE', campaignsApi.admin.campaign(campaign.id))
      await as(admin).fetch('DELETE', campaignsApi.admin.list(other.id))
    })

    it('sends a campaign to lists with tracked links, unsubscribe headers and footer; clicks count, opens only with trackOpens', async () => {
      const campaign = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, toListsInput())
      const sent = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.send(campaign.id))
      expect(['scheduled', 'sending', 'sent']).toContain(sent.status)
      await expectApiError(as(admin).fetch('PATCH', campaignsApi.admin.campaign(campaign.id), { name: 'Late' }), 409, 'not_draft')
      const stats = await deliverAll(campaign.id)
      expect(stats.counts.email).toMatchObject({ total: 2, sent: 2, skipped: 0, failed: 0 })
      expect(stats.links).toHaveLength(1)
      expect(stats.links[0]).toMatchObject({ url: 'https://example.org/story?x=1', clicks: 0 })

      const [mail] = await emailsTo(readerA)
      expect(mail?.template?.name).toBe('campaigns-message')
      expect(mail?.subject).toBe('This week')
      // The link is the short link with the delivery token; anchors and mailto stay as written.
      const link = mail!.body.match(/href="([^"]*\/l\/[^"]+)"/)?.[1]
      expect(link, mail!.body).toBeTruthy()
      expect(mail!.body).not.toContain('example.org/story')
      expect(mail!.text).toContain('[the top](#top)')
      expect(mail!.body).toContain('href="mailto:news@example.org"')
      const token = deliveryTokenOf(link!)
      expect(token).toMatch(/^cmd_[0-9a-f]{32}\.[\w-]{43}$/)
      expect(mail!.headers).toEqual({
        'List-Unsubscribe': expect.stringMatching(new RegExp(`^<http.*/api/campaigns/unsubscribe/${token.replace('.', '\\.')}>$`)),
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      })
      expect(mail!.template!.props.unsubscribeUrl).toContain(`/subscriptions/unsubscribe?token=${encodeURIComponent(token)}`)
      expect(mail!.body).toContain(mail!.template!.props.unsubscribeUrl!.replace(/&/g, '&amp;'))
      expect(mail!.body).toContain('/account/subscriptions')
      expect(mail!.body).not.toContain('/api/campaigns/o/')

      // Following the link redirects to the stored URL and counts on the delivery.
      const redirect = await fetch(new URL(link!).pathname, { redirect: 'manual', headers: { 'user-agent': BROWSER_UA } })
      expect(redirect.status).toBe(302)
      expect(redirect.headers.get('location')).toBe('https://example.org/story?x=1')
      const { deliveries, clicks } = await getDeliveries()
      const delivery = deliveries.find(row => row.id === token.split('.')[0])!
      expect(delivery).toMatchObject({ status: 'sent', clicks: 1 })
      expect(delivery.clickedAt).toBeTruthy()
      expect(clicks.filter(row => row.deliveryId === delivery.id)).toHaveLength(1)
      const after = await as(admin).json<CampaignStatsDto>('GET', campaignsApi.admin.stats(campaign.id))
      expect(after.links[0]).toMatchObject({ clicks: 1, recipients: 1 })
      expect(after.counts.email).toMatchObject({ clicked: 1, clicks: 1 })

      // A forged token is not attributed.
      await fetch(`${new URL(link!).pathname.split('/').slice(0, -1).join('/')}/${delivery.id}.${'A'.repeat(43)}`, { redirect: 'manual', headers: { 'user-agent': BROWSER_UA } })
      expect((await getDeliveries()).deliveries.find(row => row.id === delivery.id)?.clicks).toBe(1)

      // Without trackOpens the pixel answers, and counts nothing.
      const pixel = await fetch(campaignsApi.open(token))
      expect(pixel.status).toBe(200)
      expect(pixel.headers.get('content-type')).toBe('image/gif')
      expect((await getDeliveries()).deliveries.find(row => row.id === delivery.id)?.openedAt).toBeNull()
    })

    it('counts an open with trackOpens, and a one-click unsubscribe with the delivery token stops the next send', async () => {
      const campaign = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, toListsInput({ name: 'Opens', trackOpens: true }))
      await as(admin).json('POST', campaignsApi.admin.send(campaign.id))
      await deliverAll(campaign.id)
      const mail = (await emailsTo(readerA)).at(-1)!
      const pixelUrl = mail.template!.props.pixelUrl!
      expect(pixelUrl).toContain('/api/campaigns/o/cmd_')
      expect(mail.body).toContain(`<img src="${pixelUrl}"`)
      await fetch(new URL(pixelUrl).pathname)
      const stats = await as(admin).json<CampaignStatsDto>('GET', campaignsApi.admin.stats(campaign.id))
      expect(stats.counts.email?.opened).toBe(1)
      // The list counts from the delivery rows too, not the counts kept when the campaign finished (before this open).
      const page = await as(admin).json<{ items: CampaignDto[] }>('GET', `${campaignsApi.admin.campaigns}?q=Opens`)
      expect(page.items.find(item => item.id === campaign.id)?.counts?.email?.opened).toBe(1)

      // RFC 8058: the mail app posts to the List-Unsubscribe URL.
      const oneClick = mail.headers!['List-Unsubscribe']!.slice(1, -1)
      const response = await fetch(new URL(oneClick).pathname, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ list: { slug: 'weekly' }, channel: 'email', status: 'unsubscribed' })
      expect((await subscriptionOf(weekly.id, readerA))?.subscription.status).toBe('unsubscribed')

      const before = (await emailsTo(readerA)).length
      const next = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, toListsInput({ name: 'Next' }))
      await as(admin).json('POST', campaignsApi.admin.send(next.id))
      const nextStats = await deliverAll(next.id)
      expect(nextStats.counts.email).toMatchObject({ total: 1, sent: 1 })
      expect(await emailsTo(readerA)).toHaveLength(before)
    })

    it('sends a message to users following their `campaigns.message` choices, unless important', async () => {
      const keen = await registerUser('Keen')
      const quiet = await registerUser('Quiet')
      await as(quiet).json('PATCH', '/api/preferences/notifications', { topics: { 'campaigns.message': { email: false } } })
      const message = {
        kind: 'people',
        name: 'Heads up',
        channels: ['email'],
        audience: { userIds: [String(keen.id), String(quiet.id)] },
        content: { email: { subject: 'Heads up', body: 'See https://example.org/info.' } },
      }
      const plain = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, message)
      expect(await as(admin).json<CampaignPreviewDto>('GET', campaignsApi.admin.preview(plain.id))).toEqual({ recipients: 2, channels: { email: 2 } })
      await as(admin).json('POST', campaignsApi.admin.send(plain.id))
      const stats = await deliverAll(plain.id)
      expect(stats.counts.email).toMatchObject({ total: 2, sent: 1, skipped: 1 })
      expect(await emailsTo(quiet.email)).toHaveLength(0)
      const [mail] = await emailsTo(keen.email)
      expect(mail?.template?.name).toBe('campaigns-message')
      expect(mail?.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
      expect(mail!.body).toContain('/account/notifications')
      const { deliveries } = await getDeliveries()
      expect(deliveries.find(row => row.campaignId === plain.id && row.userId === quiet.id)).toMatchObject({ status: 'skipped', skipReason: 'disabled' })

      // Important: only with `campaigns:send-important`, and it reaches the user who turned email off.
      await expectApiError(as(sender).fetch('POST', campaignsApi.admin.campaigns, { ...message, important: true }), 403, 'forbidden')
      const important = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, { ...message, name: 'Important', important: true })
      await expectApiError(as(sender).fetch('POST', campaignsApi.admin.send(important.id)), 403, 'forbidden')
      await expectApiError(as(admin).fetch('POST', campaignsApi.admin.campaigns, toListsInput({ important: true })).then(async (response) => {
        const created = await response.json() as CampaignDto
        return as(admin).fetch('POST', campaignsApi.admin.send(created.id))
      }), 400, 'validation_failed')
      await as(admin).json('POST', campaignsApi.admin.send(important.id))
      await deliverAll(important.id)
      expect(await emailsTo(quiet.email)).toHaveLength(1)

      // A non-important message can still be sent by `sender`; unsubscribing with its token turns the channel off.
      const again = await as(sender).json<CampaignDto>('POST', campaignsApi.admin.campaigns, { ...message, name: 'Again' })
      await as(sender).json('POST', campaignsApi.admin.send(again.id))
      await deliverAll(again.id)
      const latest = (await emailsTo(keen.email)).at(-1)!
      const token = deliveryTokenOf(latest.template!.props.unsubscribeUrl!)
      expect(await anonymous.json('POST', campaignsApi.unsubscribe(token))).toEqual({ topic: 'campaigns.message', channel: 'email', status: 'unsubscribed' })
      const choices = await as(keen).json<{ topics: Array<{ id: string, settings: Record<string, boolean> }> }>('GET', '/api/preferences/notifications')
      expect(choices.topics.find(topic => topic.id === 'campaigns.message')?.settings.email).toBe(false)
    })

    it('sends a campaign SMS from the picked number, telling SMS its source and delivery (`@frigear-nu/sms`)', async () => {
      // The From picker's numbers: SMS's send numbers, for `sms:send-numbers` (admins), not for `campaigns:manage` alone.
      const numbers = await as(admin).json<Array<{ id: string, number: string }>>('GET', '/api/admin/sms/send-numbers')
      expect(numbers).toEqual([expect.objectContaining({ id: 'twilio:+4520000001', number: '+4520000001' })])
      await expectApiError(as(manager).fetch('GET', '/api/admin/sms/send-numbers'), 403, 'forbidden')

      const texts = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'texts', name: 'Texts', channels: ['sms'], doubleOptIn: false })
      await anonymous.json('POST', campaignsApi.subscribe('texts'), { phone: '+4520304099', consent: true, locale: 'en' })
      const input = { kind: 'lists', name: 'Text from', channels: ['sms'], audience: { listIds: [texts.id] }, content: { sms: { body: 'Doors open at 18', from: 'twilio:+4520000001' } } }
      const campaign = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, input)
      expect(campaign.content.sms).toEqual({ body: 'Doors open at 18', from: 'twilio:+4520000001' })
      await as(admin).json('POST', campaignsApi.admin.send(campaign.id))
      expect((await deliverAll(campaign.id)).counts.sms).toMatchObject({ total: 1, sent: 1 })
      const text = (await getMessages()).texts.find(entry => entry.to === '+4520304099')
      const { deliveries } = await getDeliveries()
      const delivery = deliveries.find(row => row.campaignId === campaign.id)!
      expect(text?.meta).toEqual({ campaigns: { campaignId: campaign.id, deliveryId: delivery.id }, from: 'twilio:+4520000001', source: 'campaigns', ref: delivery.id })

      // Automatic: no `from`, still the source and the delivery.
      const automatic = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, { ...input, name: 'Text automatic', content: { sms: { body: 'Doors open at 19', from: null } } })
      await as(admin).json('POST', campaignsApi.admin.send(automatic.id))
      await deliverAll(automatic.id)
      const second = (await getMessages()).texts.find(entry => entry.body.startsWith('Doors open at 19'))
      expect(second?.meta).toMatchObject({ source: 'campaigns', ref: expect.stringMatching(/^cmd_/) })
      expect(second?.meta).not.toHaveProperty('from')
      await as(admin).fetch('DELETE', campaignsApi.admin.list(texts.id))

      // To people, following their choices: through notifyUser, whose `source` and `topic` the campaign meta overrides.
      const texter = await registerUser('Texter')
      await as(texter).json('PATCH', '/api/users/me', { phone: '+4520304098' })
      await as(texter).json('PATCH', '/api/preferences/notifications', { topics: { 'campaigns.message': { sms: true } } })
      const people = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, { kind: 'people', name: 'Text people', channels: ['sms'], audience: { userIds: [String(texter.id)] }, content: { sms: { body: 'Gate B tonight', from: 'twilio:+4520000001' } } })
      await as(admin).json('POST', campaignsApi.admin.send(people.id))
      expect((await deliverAll(people.id)).counts.sms).toMatchObject({ total: 1, sent: 1 })
      const toPerson = (await getMessages()).texts.find(entry => entry.to === '+4520304098')
      const personDelivery = (await getDeliveries()).deliveries.find(row => row.campaignId === people.id)!
      expect(toPerson?.meta).toMatchObject({ from: 'twilio:+4520000001', source: 'campaigns', ref: personDelivery.id, topic: 'campaigns.message' })
    })

    it('refuses a message whose audience lists nobody', async () => {
      const draft = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, { kind: 'people', name: 'Nobody', audience: { userIds: ['nobody'] }, content: { email: { subject: 'S', body: 'B' } } })
      await expectApiError(as(admin).fetch('POST', campaignsApi.admin.send(draft.id)), 400, 'audience_not_resolved')
    })

    it('schedules and cancels', async () => {
      const campaign = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, toListsInput({ name: 'Later' }))
      await expectApiError(as(admin).fetch('POST', campaignsApi.admin.schedule(campaign.id), { scheduledAt: '2000-01-01T00:00:00Z' }), 400)
      const later = new Date(Date.now() + 3_600_000).toISOString()
      const scheduled = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.schedule(campaign.id), { scheduledAt: later })
      expect(scheduled.status).toBe('scheduled')
      await runDeliver()
      expect((await as(admin).json<CampaignDto>('GET', campaignsApi.admin.campaign(campaign.id))).status).toBe('scheduled')
      const cancelled = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.cancel(campaign.id))
      expect(cancelled.status).toBe('cancelled')
      await expectApiError(as(admin).fetch('POST', campaignsApi.admin.cancel(campaign.id)), 409, 'not_cancellable')
      await expectApiError(as(admin).fetch('DELETE', campaignsApi.admin.campaign(campaign.id)), 409, 'not_draft')
    })

    it('guards the campaign routes: cookie, token, scope, and `campaigns:pii` for deliveries', async () => {
      const first = await sentWeeklyIssue()
      expect(first).toBeTruthy()
      await expectApiError(anonymous.fetch('GET', campaignsApi.admin.campaigns), 401)
      await expectApiError(as(member).fetch('GET', campaignsApi.admin.campaigns), 403, 'forbidden')
      await expectApiError(anonymous.fetch('GET', campaignsApi.admin.campaign('cmp_missing')), 401)
      await expectApiError(as(member).fetch('GET', campaignsApi.admin.campaign('cmp_missing')), 403)
      await expectApiError(as(admin).fetch('GET', campaignsApi.admin.campaign('cmp_missing')), 404, 'not_found')

      // `campaigns:manage` sees campaigns and stats, but does not send.
      expect((await as(manager).json<CampaignStatsDto>('GET', campaignsApi.admin.stats(first!.id))).status).toBe('sent')
      const draft = await as(manager).json<CampaignDto>('POST', campaignsApi.admin.campaigns, toListsInput({ name: 'Manager draft' }))
      await expectApiError(as(manager).fetch('POST', campaignsApi.admin.send(draft.id)), 403, 'forbidden')

      // Deliveries name recipients: only with `campaigns:pii`, which `campaigns:*` never reaches.
      const withPii = await as(admin).json<{ items: CampaignDeliveryDto[], total: number }>('GET', campaignsApi.admin.deliveries(first!.id))
      expect(withPii.total).toBeGreaterThan(0)
      expect(withPii.items.some(item => item.recipient.address?.endsWith('@reader.test'))).toBe(true)
      await expectApiError(as(wild).fetch('GET', campaignsApi.admin.deliveries(first!.id)), 403, 'forbidden')
      await expectApiError(as(manager).fetch('GET', campaignsApi.admin.deliveries(first!.id)), 403, 'forbidden')

      const manage = await createToken(admin.cookie, [campaignsAccess.permissions.manage])
      expect((await bearer(manage).json<{ total: number }>('GET', campaignsApi.admin.campaigns)).total).toBeGreaterThan(0)
      await expectApiError(bearer(manage).fetch('GET', campaignsApi.admin.deliveries(first!.id)), 403, 'insufficient_scope')
      const pii = await createToken(admin.cookie, [campaignsAccess.permissions.manage, campaignsAccess.permissions.pii])
      expect((await bearer(pii).json<{ total: number }>('GET', campaignsApi.admin.deliveries(first!.id))).total).toBe(withPii.total)
      const noScope = await createToken(admin.cookie, [campaignsAccess.permissions.subscriptions])
      await expectApiError(bearer(noScope).fetch('GET', campaignsApi.admin.campaigns), 403, 'insufficient_scope')
    })

    it('counts skipped deliveries by reason', async () => {
      const { items } = await as(admin).json<{ items: CampaignDto[] }>('GET', `${campaignsApi.admin.campaigns}?status=sent&kind=people`)
      const all = await Promise.all(items.map(item => as(admin).json<CampaignStatsDto>('GET', campaignsApi.admin.stats(item.id))))
      const stats = all.find(entry => (entry.counts.email?.skipped ?? 0) > 0)!
      // The plain message skipped the user who turned email off for messages.
      expect(stats.skipReasons.disabled).toBeGreaterThanOrEqual(1)
      for (const entry of all) {
        const skipped = Object.values(entry.counts).reduce((sum, counts) => sum + (counts?.skipped ?? 0), 0)
        expect(Object.values(entry.skipReasons).reduce<number>((sum, count) => sum + (count ?? 0), 0)).toBe(skipped)
      }
    })

    it('looks up people for the message form: names for `campaigns:manage`, emails with `campaigns:pii`', async () => {
      const byName = await as(manager).json<CampaignUserLookupDto[]>('GET', `${campaignsApi.admin.users}?q=Sender`)
      expect(byName.map(user => user.id)).toContain(sender.id)
      expect(byName.every(user => !('email' in user))).toBe(true)
      // Without `campaigns:pii` an email address finds nobody.
      expect(await as(manager).json<CampaignUserLookupDto[]>('GET', `${campaignsApi.admin.users}?q=${encodeURIComponent(sender.email)}`)).toEqual([])
      const withPii = await as(admin).json<CampaignUserLookupDto[]>('GET', `${campaignsApi.admin.users}?q=${encodeURIComponent(sender.email)}`)
      expect(withPii).toEqual([expect.objectContaining({ id: sender.id, email: sender.email })])
      const byId = await as(manager).json<CampaignUserLookupDto[]>('GET', `${campaignsApi.admin.users}?ids=${sender.id},${admin.id},x`)
      expect(byId.map(user => user.id).sort()).toEqual([admin.id, sender.id].sort())
      await expectApiError(as(member).fetch('GET', `${campaignsApi.admin.users}?q=Sender`), 403, 'forbidden')
    })

    it('renders the campaign pages, with the send actions and the recipients only for those allowed', async () => {
      const sent = await sentWeeklyIssue()
      const draft = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, toListsInput({ name: 'Page draft' }))
      const message = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, { kind: 'people', name: 'Page message', audience: { userIds: [String(sender.id)] }, channels: ['email', 'push'] })
      const render = async (session: Session, path: string) => {
        const response = await fetch(path, { headers: { cookie: session.cookie } })
        const html = await response.text()
        expect(response.status, `${path}: ${html.slice(0, 3000)}`).toBe(200)
        return html
      }
      const list = await render(admin, '/admin/campaigns')
      expect(list).toContain('data-campaigns-table')
      expect(list).toContain('Page draft')
      await render(admin, '/admin/campaigns/lists')
      await render(admin, `/admin/campaigns/${message.id}`)
      expect(await render(admin, '/admin/campaigns/cmp_missing')).toContain('Campaign not found')

      // Deliveries name recipients: `campaigns:pii` only, which `campaigns:*` never reaches.
      expect(await render(admin, `/admin/campaigns/${sent!.id}`)).toContain('data-campaign-deliveries')
      expect(await render(wild, `/admin/campaigns/${sent!.id}`)).not.toContain('data-campaign-deliveries')
      expect(await render(manager, `/admin/campaigns/${sent!.id}`)).not.toContain('data-campaign-deliveries')

      // Send and schedule need `campaigns:send`; a draft that is ready shows no list of what is missing.
      const ready = await render(admin, `/admin/campaigns/${draft.id}`)
      expect(ready).toContain('data-campaign-send')
      expect(ready).toContain('data-campaign-schedule')
      expect(ready).not.toContain('data-campaign-issues')
      expect(await render(sender, `/admin/campaigns/${draft.id}`)).toContain('data-campaign-send')
      expect(await render(manager, `/admin/campaigns/${draft.id}`)).not.toContain('data-campaign-send')
      // The message has no texts yet: it lists what is missing.
      expect(await render(admin, `/admin/campaigns/${message.id}`)).toContain('data-campaign-issues')
      await as(admin).fetch('DELETE', campaignsApi.admin.campaign(draft.id))
      await as(admin).fetch('DELETE', campaignsApi.admin.campaign(message.id))
    })

    it('prunes the per-recipient rows after `retentionDays`, keeping the counts', async () => {
      const sent = await sentWeeklyIssue()
      const before = await as(admin).json<CampaignStatsDto>('GET', campaignsApi.admin.stats(sent!.id))
      await $fetch('/api/test/retention', { method: 'POST', body: { now: new Date(Date.now() + 400 * 86_400_000).toISOString() } })
      expect((await getDeliveries()).deliveries.filter(row => row.campaignId === sent!.id)).toHaveLength(0)
      const after = await as(admin).json<CampaignStatsDto>('GET', campaignsApi.admin.stats(sent!.id))
      expect(after.counts).toEqual(before.counts)
    })
  })

  describe('managed campaigns (a test owner: gatherings)', () => {
    let organizer: Session
    let guestA: Session
    let guestB: Session
    const day = 24 * 60 * 60_000
    const inDays = (days: number) => new Date(Date.now() + days * day).toISOString()
    const gathering = (body: Record<string, unknown>) => $fetch<{ changed: number }>('/api/test/gathering', { method: 'POST', body })
    const ownerApi = (id: string) => campaignsApi.admin.ownerCampaigns('gathering', id)
    const reminder = (extra: Record<string, unknown> = {}) => ({
      name: 'Reminder',
      audience: 'guests',
      trigger: { type: 'relative', anchor: 'startsAt', offsetMinutes: -24 * 60 },
      content: { email: { subject: 'Tomorrow: {{gathering.name}}', body: 'Hi {{recipient.name}}, [{{gathering.name}}]({{gathering.url}}) starts {{gathering.startsAt}}.' } },
      ...extra,
    })

    async function deliverUntil(id: string, statuses: string[]): Promise<CampaignDto> {
      for (let run = 0; run < 10; run++) {
        await runDeliver()
        const campaign = await as(admin).json<CampaignDto>('GET', campaignsApi.admin.campaign(id))
        if (statuses.includes(campaign.status)) return campaign
      }
      throw new Error(`campaign ${id} did not reach ${statuses.join(' or ')}`)
    }

    // In the first test: the server is only reachable inside tests (the context is set per test).
    it('sets up an organizer, two guests and a gathering', async () => {
      organizer = await registerUser('Organizer', 'organizer.test')
      guestA = await registerUser('GuestA')
      guestB = await registerUser('GuestB')
      await gathering({ id: 'gth_spring', name: 'Spring gathering', startsAt: inDays(10), guests: [guestA.id] })
    })

    it('lets the owner\'s managers in through its permission: cookie and token, not the general campaigns, never the addresses', async () => {
      const listed = await as(organizer).json<CampaignOwnerCampaignsDto>('GET', ownerApi('gth_spring'))
      expect(listed.owner).toMatchObject({ type: 'gathering', id: 'gth_spring', name: 'Spring gathering', live: true })
      expect(listed.owner.anchors.startsAt).toBeTruthy()
      await expectApiError(anonymous.fetch('GET', ownerApi('gth_spring')), 401)
      await expectApiError(as(member).fetch('GET', ownerApi('gth_spring')), 403, 'forbidden')
      // `campaigns:*` is not the owner's permission.
      await expectApiError(as(wild).fetch('GET', ownerApi('gth_spring')), 403, 'forbidden')
      await expectApiError(as(organizer).fetch('GET', ownerApi('gth_missing')), 404, 'not_found')
      await expectApiError(as(organizer).fetch('GET', campaignsApi.admin.ownerCampaigns('nothing', 'x')), 404, 'not_found')
      await expectApiError(as(organizer).fetch('GET', campaignsApi.admin.campaigns), 403, 'forbidden')

      const token = await createToken(organizer.cookie, ['gatherings:manage'])
      expect((await bearer(token).json<CampaignOwnerCampaignsDto>('GET', ownerApi('gth_spring'))).owner.name).toBe('Spring gathering')
      const other = await createToken(organizer.cookie, [campaignsAccess.permissions.subscriptions])
      await expectApiError(bearer(other).fetch('GET', ownerApi('gth_spring')), 403, 'insufficient_scope')

      const draft = await as(organizer).json<CampaignDto>('POST', ownerApi('gth_spring'), reminder({ name: 'Access check' }))
      expect(draft).toMatchObject({ kind: 'people', status: 'draft', topic: 'gatherings.message', owner: { type: 'gathering', id: 'gth_spring', name: 'Spring gathering' } })
      expect(draft.audience).toEqual({ grants: [{ kind: 'gathering', gatheringId: 'gth_spring' }], ownerAudience: 'guests' })
      expect((await bearer(token).json<CampaignDto>('GET', campaignsApi.admin.campaign(draft.id))).id).toBe(draft.id)
      expect(await as(organizer).json<CampaignPreviewDto>('GET', campaignsApi.admin.preview(draft.id))).toEqual({ recipients: 1, channels: { email: 1 } })
      // Who it went to stays `campaigns:pii`, which neither the owner's permission nor `campaigns:*` reaches.
      await expectApiError(as(organizer).fetch('GET', campaignsApi.admin.deliveries(draft.id)), 403, 'forbidden')
      await expectApiError(as(wild).fetch('GET', campaignsApi.admin.deliveries(draft.id)), 403, 'forbidden')
      // Another owner's or an unmanaged campaign: refused, before any 404.
      const own = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, { kind: 'people', name: 'Not theirs', audience: { userIds: [String(guestA.id)] } })
      await expectApiError(as(organizer).fetch('GET', campaignsApi.admin.campaign(own.id)), 403, 'forbidden')
      await expectApiError(as(organizer).fetch('GET', campaignsApi.admin.campaign('cmp_missing')), 403, 'forbidden')
      await expectApiError(as(organizer).fetch('PATCH', campaignsApi.admin.ownerCampaign('gathering', 'gth_spring', own.id), { name: 'Mine' }), 404, 'not_found')
      // Important stays `campaigns:send-important`.
      await expectApiError(as(organizer).fetch('POST', ownerApi('gth_spring'), reminder({ important: true })), 403, 'forbidden')
      expect((await as(organizer).fetch('DELETE', campaignsApi.admin.ownerCampaign('gathering', 'gth_spring', draft.id))).status).toBe(204)
      await as(admin).fetch('DELETE', campaignsApi.admin.campaign(own.id))
    })

    it('checks the audience, dates, happenings and variables against the owner; the general routes do not edit it', async () => {
      await expectApiError(as(organizer).fetch('POST', ownerApi('gth_spring'), reminder({ audience: 'everyone' })), 400, 'validation_failed')
      await expectApiError(as(organizer).fetch('POST', ownerApi('gth_spring'), reminder({ trigger: { type: 'relative', anchor: 'endsAt', offsetMinutes: 0 } })), 400, 'validation_failed')
      await expectApiError(as(organizer).fetch('POST', ownerApi('gth_spring'), reminder({ trigger: { type: 'event', key: 'ticket.paid' } })), 400, 'validation_failed')
      await expectApiError(as(organizer).fetch('POST', ownerApi('gth_spring'), reminder({ content: { email: { subject: '{{gathering.venue}}', body: 'B' } } })), 400, 'validation_failed')
      const draft = await as(organizer).json<CampaignDto>('POST', ownerApi('gth_spring'), reminder({ name: 'Read-only check' }))
      await expectApiError(as(admin).fetch('PATCH', campaignsApi.admin.campaign(draft.id), { name: 'Changed' }), 409, 'campaign_managed')
      await expectApiError(as(admin).fetch('DELETE', campaignsApi.admin.campaign(draft.id)), 409, 'campaign_managed')
      // Relative: armed, not sent by hand.
      await expectApiError(as(organizer).fetch('POST', campaignsApi.admin.send(draft.id)), 409, 'trigger_not_manual')
      const renamed = await as(organizer).json<CampaignDto>('PATCH', campaignsApi.admin.ownerCampaign('gathering', 'gth_spring', draft.id), { name: 'Renamed' })
      expect(renamed.name).toBe('Renamed')
      // Listed in the general admin, filtered by owner, named by it.
      const managed = await as(admin).json<{ items: CampaignDto[] }>('GET', `${campaignsApi.admin.campaigns}?owner=gathering&pageSize=100`)
      expect(managed.items.find(item => item.id === draft.id)?.owner).toEqual({ type: 'gathering', id: 'gth_spring', name: 'Spring gathering', url: '/gatherings/gth_spring' })
      const own = await as(admin).json<{ items: CampaignDto[] }>('GET', `${campaignsApi.admin.campaigns}?owner=own&pageSize=100`)
      expect(own.items.every(item => item.owner === null)).toBe(true)
      const html = await $fetch<string>(`/admin/campaigns/${draft.id}`, { headers: { cookie: admin.cookie } })
      expect(html).toContain('data-campaign-managed')
      expect(html).toContain('data-campaign-read-only')
      expect(html).not.toContain('data-campaign-send')
      await as(organizer).fetch('DELETE', campaignsApi.admin.ownerCampaign('gathering', 'gth_spring', draft.id))
    })

    it('times a relative message from the owner\'s date, follows the date, and resolves its audience when it starts', async () => {
      await gathering({ id: 'gth_follow', name: 'Follow', startsAt: inDays(10), guests: [guestA.id] })
      const draft = await as(organizer).json<CampaignDto>('POST', ownerApi('gth_follow'), reminder())
      const armed = await as(organizer).json<CampaignDto>('POST', campaignsApi.admin.activate(draft.id))
      expect(armed.status).toBe('scheduled')
      expect(Math.abs(new Date(armed.scheduledAt!).getTime() - (Date.now() + 9 * day))).toBeLessThan(60_000)
      await expectApiError(as(organizer).fetch('POST', campaignsApi.admin.activate(draft.id)), 409, 'not_draft')

      // The date moves: so does the message. Not live: it is held; live again: scheduled again.
      const later = inDays(20)
      expect((await gathering({ id: 'gth_follow', startsAt: later })).changed).toBe(1)
      const moved = await as(organizer).json<CampaignDto>('GET', campaignsApi.admin.campaign(draft.id))
      // Timestamps are stored to the second.
      expect(Math.abs(new Date(moved.scheduledAt!).getTime() - (new Date(later).getTime() - day))).toBeLessThan(1000)
      await gathering({ id: 'gth_follow', live: false })
      expect((await as(admin).json<CampaignDto>('GET', campaignsApi.admin.campaign(draft.id))).status).toBe('held')
      await gathering({ id: 'gth_follow', live: true })
      expect((await as(admin).json<CampaignDto>('GET', campaignsApi.admin.campaign(draft.id))).status).toBe('scheduled')

      // A guest who joins after it was armed still gets it: the audience is read when it starts.
      await gathering({ id: 'gth_follow', guests: [guestA.id, guestB.id] })
      await runDeliver({ now: new Date(new Date(later).getTime() - day + 60_000).toISOString() })
      const sent = await deliverUntil(draft.id, ['sent'])
      expect(sent.counts?.email).toMatchObject({ total: 2, sent: 2 })
      const [mail] = (await emailsTo(guestB.email)).filter(email => email.subject === 'Tomorrow: Follow')
      expect(mail).toBeTruthy()
      expect(mail!.body).toContain('Hi GuestB,')
      expect(mail!.body).toMatch(/href="http[^"]+\/l\/[^"]+"[^>]*>Follow<\/a>/)
      expect(mail!.body).toContain('You get this because you are part of Follow.')
      expect(mail!.body).not.toContain('{{')
    })

    it('holds a message whose time has passed instead of sending it late; it can then be sent now', async () => {
      await gathering({ id: 'gth_soon', name: 'Soon', startsAt: inDays(5), guests: [guestA.id] })
      const draft = await as(organizer).json<CampaignDto>('POST', ownerApi('gth_soon'), reminder({ name: 'Three weeks before', trigger: { type: 'relative', anchor: 'startsAt', offsetMinutes: -21 * 24 * 60 } }))
      const held = await as(organizer).json<CampaignDto>('POST', campaignsApi.admin.activate(draft.id))
      expect(held.status).toBe('held')
      await runDeliver()
      expect((await as(admin).json<CampaignDto>('GET', campaignsApi.admin.campaign(draft.id))).status).toBe('held')
      const listed = await as(organizer).json<CampaignOwnerCampaignsDto>('GET', ownerApi('gth_soon'))
      expect(listed.campaigns.find(item => item.id === draft.id)?.status).toBe('held')
      await as(organizer).json('POST', campaignsApi.admin.send(draft.id))
      expect((await deliverUntil(draft.id, ['sent'])).counts?.email).toMatchObject({ sent: 1 })

      // `ifLate: 'send'` goes out at once instead.
      const late = await as(organizer).json<CampaignDto>('POST', ownerApi('gth_soon'), reminder({ name: 'Late but send', trigger: { type: 'relative', anchor: 'startsAt', offsetMinutes: -21 * 24 * 60, ifLate: 'send' } }))
      expect((await as(organizer).json<CampaignDto>('POST', campaignsApi.admin.activate(late.id))).status).toBe('scheduled')
      expect((await deliverUntil(late.id, ['sent'])).status).toBe('sent')
    })

    it('sends an armed message to each person its owner names, once, and stops when paused', async () => {
      await gathering({ id: 'gth_doors', name: 'Doors', startsAt: inDays(3), guests: [guestA.id, guestB.id] })
      const welcome = await as(organizer).json<CampaignDto>('POST', ownerApi('gth_doors'), {
        name: 'Welcome',
        audience: 'guests',
        trigger: { type: 'event', key: 'checked-in' },
        content: { email: { subject: 'Welcome to {{gathering.name}}', body: 'Glad you came, {{recipient.name}}.' } },
      })
      // Not armed yet: nothing happens.
      expect((await $fetch<{ reached: number }>('/api/test/gathering-trigger', { method: 'POST', body: { id: 'gth_doors', key: 'checked-in', userIds: [guestA.id] } })).reached).toBe(0)
      expect((await as(organizer).json<CampaignDto>('POST', campaignsApi.admin.activate(welcome.id))).status).toBe('active')
      const fire = (userIds: number[]) => $fetch<{ reached: number }>('/api/test/gathering-trigger', { method: 'POST', body: { id: 'gth_doors', key: 'checked-in', userIds } })
      expect((await fire([guestA.id])).reached).toBe(1)
      await fire([guestA.id])
      await runDeliver()
      await runDeliver()
      expect((await emailsTo(guestA.email)).filter(email => email.subject === 'Welcome to Doors')).toHaveLength(1)
      expect((await as(organizer).json<CampaignStatsDto>('GET', campaignsApi.admin.stats(welcome.id))).counts.email).toMatchObject({ total: 1, sent: 1 })

      const paused = await as(organizer).json<CampaignDto>('POST', campaignsApi.admin.pause(welcome.id))
      expect(paused.status).toBe('paused')
      expect((await fire([guestB.id])).reached).toBe(0)
      await expectApiError(as(organizer).fetch('POST', campaignsApi.admin.pause(welcome.id)), 409, 'not_active')
      expect((await as(organizer).json<CampaignDto>('POST', campaignsApi.admin.resume(welcome.id))).status).toBe('active')
      await fire([guestB.id])
      await runDeliver()
      expect((await emailsTo(guestB.email)).filter(email => email.subject === 'Welcome to Doors')).toHaveLength(1)
      // Still armed: it never finishes on its own.
      expect((await as(admin).json<CampaignDto>('GET', campaignsApi.admin.campaign(welcome.id))).status).toBe('active')
    })

    it('unsubscribing from an owner\'s message turns off its topic only', async () => {
      const keen = await registerUser('KeenGuest')
      await gathering({ id: 'gth_topic', name: 'Topic', startsAt: inDays(4), guests: [keen.id] })
      const notice = await as(organizer).json<CampaignDto>('POST', ownerApi('gth_topic'), reminder({ name: 'Notice', trigger: { type: 'manual' }, content: { email: { subject: 'Topic notice', body: 'Hello.' } } }))
      await as(organizer).json('POST', campaignsApi.admin.send(notice.id))
      await deliverUntil(notice.id, ['sent'])
      const mail = (await emailsTo(keen.email)).find(email => email.subject === 'Topic notice')!
      const token = deliveryTokenOf(mail.template!.props.unsubscribeUrl!)
      expect(await anonymous.json('POST', campaignsApi.unsubscribe(token))).toEqual({ topic: 'gatherings.message', channel: 'email', status: 'unsubscribed' })
      const choices = await as(keen).json<{ topics: Array<{ id: string, settings: Record<string, boolean> }> }>('GET', '/api/preferences/notifications')
      expect(choices.topics.find(topic => topic.id === 'gatherings.message')?.settings.email).toBe(false)
      expect(choices.topics.find(topic => topic.id === 'campaigns.message')?.settings.email).toBe(true)

      // The next gathering message skips them; a message of the site still reaches them.
      const second = await as(organizer).json<CampaignDto>('POST', ownerApi('gth_topic'), reminder({ name: 'Second', trigger: { type: 'manual' }, content: { email: { subject: 'Topic second', body: 'Again.' } } }))
      await as(organizer).json('POST', campaignsApi.admin.send(second.id))
      expect((await deliverUntil(second.id, ['sent'])).counts?.email).toMatchObject({ skipped: 1 })
      const site = await as(admin).json<CampaignDto>('POST', campaignsApi.admin.campaigns, { kind: 'people', name: 'Site news', audience: { userIds: [String(keen.id)] }, content: { email: { subject: 'Site news', body: 'News.' } } })
      await as(admin).json('POST', campaignsApi.admin.send(site.id))
      await deliverUntil(site.id, ['sent'])
      expect((await emailsTo(keen.email)).map(email => email.subject)).toEqual(['Topic notice', 'Site news'])
    })

    it('cancels what waits and pauses what is armed when the owner is removed', async () => {
      await gathering({ id: 'gth_gone', name: 'Gone', startsAt: inDays(30), guests: [guestA.id] })
      const waiting = await as(organizer).json<CampaignDto>('POST', ownerApi('gth_gone'), reminder())
      await as(organizer).json('POST', campaignsApi.admin.activate(waiting.id))
      const armed = await as(organizer).json<CampaignDto>('POST', ownerApi('gth_gone'), reminder({ name: 'Armed', trigger: { type: 'event', key: 'checked-in' } }))
      await as(organizer).json('POST', campaignsApi.admin.activate(armed.id))
      expect((await $fetch<{ changed: number }>('/api/test/gathering-remove', { method: 'POST', body: { id: 'gth_gone' } })).changed).toBe(2)
      expect((await as(admin).json<CampaignDto>('GET', campaignsApi.admin.campaign(waiting.id))).status).toBe('cancelled')
      expect((await as(admin).json<CampaignDto>('GET', campaignsApi.admin.campaign(armed.id))).status).toBe('paused')
    })
  })

  describe('lists at account sign-up', () => {
    let offered: CampaignListDto
    let offeredPrivate: CampaignListDto
    let members: CampaignListDto
    let membersConfirm: CampaignListDto

    // Created in the first test: the server is only reachable inside tests (the context is set per test).
    it('stores the sign-up mode, off by default, and refuses unknown modes', async () => {
      offered = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'offered', name: 'Offered', doubleOptIn: false, signupMode: 'offer', consentText: 'Yes, send me offers' })
      offeredPrivate = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'offered-private', name: 'Offered, private', public: false, signupMode: 'offer' })
      members = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'members', name: 'Members', doubleOptIn: false, signupMode: 'auto' })
      membersConfirm = await as(admin).json<CampaignListDto>('POST', campaignsApi.admin.lists, { slug: 'members-confirm', name: 'Members (confirmed)', signupMode: 'auto' })
      expect(news.signupMode).toBe('off')
      expect(members.signupMode).toBe('auto')
      await expectApiError(as(admin).fetch('PATCH', campaignsApi.admin.list(offered.id), { signupMode: 'always' }), 400)
    })

    it('lists the public offered lists for the registration form, to anybody', async () => {
      const lists = await anonymous.json<CampaignSignupListDto[]>('GET', campaignsApi.signupLists)
      expect(lists).toEqual([{ id: offered.id, slug: 'offered', name: 'Offered', description: null, consentText: 'Yes, send me offers' }])
    })

    it('adds a new account to the automatic lists, active or waiting for its confirmation', async () => {
      const joined = await registerUser('Joiner')
      const active = await subscriptionOf(members.id, joined.email)
      expect(active?.subscription).toMatchObject({ status: 'active', source: 'account', consentVersion: 1, channel: 'email' })
      expect(active?.contact).toMatchObject({ email: joined.email, userId: joined.id, name: 'Joiner' })
      // The address is not verified yet and the list asks for a confirmation: it waits for it, and the email went out.
      expect((await subscriptionOf(membersConfirm.id, joined.email))?.subscription).toMatchObject({ status: 'pending', source: 'account' })
      expect((await emailsTo(joined.email)).map(mail => mail.template?.name)).toEqual(['campaigns-confirm'])
      // Not on the offered list: nothing was ticked.
      expect(await subscriptionOf(offered.id, joined.email)).toBeUndefined()
    })

    it('adds a new account to the offered lists it ticked, and ignores ids of lists that are not offered', async () => {
      const ticked = await registerUser('Ticker', 'example.com', { campaigns: { listIds: [offered.id, offeredPrivate.id, news.id, hidden.id, 'cml_missing'] } })
      expect((await subscriptionOf(offered.id, ticked.email))?.subscription).toMatchObject({ status: 'active', source: 'account', consentVersion: 1 })
      for (const list of [offeredPrivate, news, hidden]) expect(await subscriptionOf(list.id, ticked.email)).toBeUndefined()

      // Extras of the wrong shape sign up for nothing but the automatic lists, and never stop the registration.
      const odd = await registerUser('Odd', 'example.com', { campaigns: { listIds: 'all' } })
      expect(await subscriptionOf(offered.id, odd.email)).toBeUndefined()
      expect((await subscriptionOf(members.id, odd.email))?.subscription.status).toBe('active')
    })

    it('adds all current accounts after a preview of the number, never adding back who unsubscribed', async () => {
      // Someone who left the automatic list.
      const quitter = await registerUser('Quitter')
      await as(quitter).json('PATCH', campaignsApi.me.subscriptions, { lists: { [members.id]: { email: false } } })
      expect((await subscriptionOf(members.id, quitter.email))?.subscription.status).toBe('unsubscribed')

      const preview = await as(manager).json<CampaignAddAccountsPreviewDto>('GET', campaignsApi.admin.accounts(members.id))
      // At least the accounts of the earlier suites, which registered before the list existed.
      expect(preview.accounts).toBeGreaterThanOrEqual(4)
      const result = await as(manager).json<CampaignAddAccountsResultDto>('POST', campaignsApi.admin.accounts(members.id))
      expect(result).toEqual({ added: preview.accounts })
      expect(await as(manager).json<CampaignAddAccountsPreviewDto>('GET', campaignsApi.admin.accounts(members.id))).toEqual({ accounts: 0 })
      expect(await as(manager).json<CampaignAddAccountsResultDto>('POST', campaignsApi.admin.accounts(members.id))).toEqual({ added: 0 })

      expect((await subscriptionOf(members.id, admin.email))?.subscription).toMatchObject({ status: 'active', source: 'admin' })
      expect((await subscriptionOf(members.id, quitter.email))?.subscription.status).toBe('unsubscribed')
    })

    it('adds only verified accounts to an automatic list with double opt-in', async () => {
      const unverified = await registerUser('Unverified')
      const verified = await registerUser('Verified')
      await verifyEmail(verified.id)
      // Both joined at registration (pending: not verified then); take them off to see what adding everyone does.
      for (const session of [unverified, verified]) await as(session).json('PATCH', campaignsApi.me.subscriptions, { lists: { [membersConfirm.id]: { email: false } } })
      const rows = await getSubscriptions()
      expect(rows.filter(row => row.subscription.listId === membersConfirm.id && [unverified.email, verified.email].includes(row.contact.email)).map(row => row.subscription.status)).toEqual(['unsubscribed', 'unsubscribed'])

      // A verified account that is not on the list: it registered while the list did not add new accounts.
      await as(admin).json('PATCH', campaignsApi.admin.list(membersConfirm.id), { signupMode: 'off' })
      const outsider = await registerUser('Outsider')
      await verifyEmail(outsider.id)
      await as(admin).json('PATCH', campaignsApi.admin.list(membersConfirm.id), { signupMode: 'auto' })

      const before = (await getMessages()).emails.length
      const result = await as(admin).json<CampaignAddAccountsResultDto>('POST', campaignsApi.admin.accounts(membersConfirm.id))
      // Unverified accounts are left out, verified ones are active at once: nobody gets a confirmation email.
      expect(result.added).toBeGreaterThanOrEqual(1)
      expect((await getMessages()).emails.length).toBe(before)
      expect((await subscriptionOf(membersConfirm.id, outsider.email))?.subscription).toMatchObject({ status: 'active', source: 'admin' })
      expect(await subscriptionOf(membersConfirm.id, admin.email)).toBeUndefined()
      expect((await subscriptionOf(membersConfirm.id, verified.email))?.subscription.status).toBe('unsubscribed')
    })

    it('adds accounts to automatic lists only, behind campaigns:manage, and shows the action on the list page', async () => {
      await expectApiError(as(admin).fetch('GET', campaignsApi.admin.accounts(news.id)), 409, 'signup_mode')
      await expectApiError(as(admin).fetch('POST', campaignsApi.admin.accounts(offered.id)), 409, 'signup_mode')
      await expectApiError(as(member).fetch('GET', campaignsApi.admin.accounts(members.id)), 403, 'forbidden')
      await expectApiError(as(member).fetch('POST', campaignsApi.admin.accounts(members.id)), 403, 'forbidden')
      await expectApiError(anonymous.fetch('POST', campaignsApi.admin.accounts(members.id)), 401)

      const page = async (list: CampaignListDto) => (await fetch(`/admin/campaigns/lists/${list.id}`, { headers: { cookie: admin.cookie } })).text()
      const auto = await page(members)
      expect(auto).toContain('data-list-signup-mode')
      expect(auto).toContain('data-list-add-accounts')
      expect(await page(offered)).not.toContain('data-list-add-accounts')
    })

    // Registrations after this suite stay off these lists.
    it('stops adding new accounts once the mode is off', async () => {
      for (const list of [members, membersConfirm]) {
        expect((await as(admin).json<CampaignListDto>('PATCH', campaignsApi.admin.list(list.id), { signupMode: 'off' })).signupMode).toBe('off')
      }
      const late = await registerUser('Late')
      expect(await subscriptionOf(members.id, late.email)).toBeUndefined()
    })
  })
})
