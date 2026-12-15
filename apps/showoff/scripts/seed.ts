/**
 * Fills a local dev instance of apps/website with invented demo data for the showoff recording.
 *
 * Start the site first (`pnpm dev`, with apps/website/.env holding NUXT_ACL_ADMINS=admin@showoff.test and
 * NUXT_TEAMS_SEED_ENABLED=true), then run `pnpm showoff:seed`. Meant for a fresh database: an item that already exists
 * (409) is skipped. Only the admin's email verification touches the database directly; everything else goes through
 * the site's own HTTP API.
 *
 * Safe by construction: it refuses a database that holds any non-demo user or was seeded before. Record from a fresh
 * one (`pnpm showoff:seed --reset` with the site stopped), never from an everyday dev database.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ADMIN, APPLICANT, BASE_URL, PASSWORD, VOLUNTEERS, VOLUNTEER } from './config'

const here = dirname(fileURLToPath(import.meta.url))
// The site's libsql file (apps/website nuxt.config `hub.db`), relative to the checkout the script runs in.
const DB = process.env.SHOWOFF_DB ?? resolve(here, '../../website/.data/db/sqlite.db')
const AUTH_DIR = resolve(here, '../.auth')

type Json = Record<string, unknown>
interface Session { email: string, cookie: string }

function fakeIp(seed: string) {
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return `198.51.100.${h % 250 + 1}`
}

/**
 * fetch, waiting out a dev server restart: Nuxt dev rebuilds now and then while the seed runs, refusing connections or
 * answering 503 for a few seconds. Neither reached the app, so the request is safe to send again.
 */
async function send(url: string, init?: RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, init)
      if (res.status !== 503 || attempt >= 40) return res
    }
    catch (error) {
      const code = (error as { cause?: { code?: string } }).cause?.code
      if (attempt >= 40 || (code !== 'ECONNREFUSED' && code !== 'ECONNRESET')) throw error
    }
    await new Promise(done => setTimeout(done, 3000))
  }
}

async function call<T = Json>(session: Session | null, method: string, path: string, body?: unknown, okStatus: number[] = []): Promise<T | null> {
  const res = await send(BASE_URL + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(session ? { cookie: session.cookie } : {}),
      // A client address per person (documentation range), so the forms' per-client submission limit is per person.
      'x-forwarded-for': fakeIp(session?.email ?? String(Math.random())),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (okStatus.includes(res.status)) return null
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${await res.text()}`)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

function idOf(record: unknown): string {
  const r = record as Json | null
  const id = r?.id ?? (r?.data as Json | undefined)?.id ?? (Object.values(r ?? {}).find(v => v && typeof v === 'object' && 'id' in (v as Json)) as Json | undefined)?.id
  if (id === undefined) throw new Error(`No id in ${JSON.stringify(record).slice(0, 300)}`)
  return String(id)
}

/** Creates a record, or finds the existing one (by `match`) when the create answers 409. */
async function ensure(session: Session, path: string, body: Json, listPath: string, match: (r: Json) => boolean): Promise<string> {
  const created = await call(session, 'POST', path, body, [409])
  if (created) return idOf(created)
  const found = (await list(session, listPath)).find(match)
  if (!found) throw new Error(`${path}: exists but not found in ${listPath}`)
  return String(found.id)
}

async function register(name: string, email: string) {
  await call(null, 'POST', '/api/auth/register', { name, email, password: PASSWORD }, [409])
}

async function login(email: string): Promise<Session> {
  const res = await send(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  })
  if (!res.ok) throw new Error(`login ${email} → ${res.status} ${await res.text()}`)
  const cookie = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  return { email, cookie }
}

/** Accepts the site's current terms (otherwise every page opens on the terms prompt), then signs in again. */
async function loginAccepted(email: string): Promise<Session> {
  const session = await login(email)
  const terms = await call<Json>(session, 'GET', '/api/users/me/terms', undefined, [404])
  const version = (terms?.version ?? (terms?.current as Json | undefined)?.version) as string | undefined
  if (!version) return session
  await call(session, 'POST', '/api/users/me/terms', { version, locale: 'en' })
  return login(email)
}

function saveStorageState(name: string, session: Session) {
  mkdirSync(AUTH_DIR, { recursive: true })
  const cookies = session.cookie.split('; ').map((pair) => {
    const i = pair.indexOf('=')
    return { name: pair.slice(0, i), value: pair.slice(i + 1), domain: 'localhost', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' as const }
  })
  writeFileSync(resolve(AUTH_DIR, `${name}.json`), JSON.stringify({ cookies, origins: [] }, null, 2))
}

const t = (en: string, da: string) => ({ en, da })
const day = (offset: number) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}
const at = (offset: number, hour: number) => `${day(offset)}T${String(hour).padStart(2, '0')}:00:00Z`

async function list(session: Session, path: string): Promise<Json[]> {
  const res = await call<unknown>(session, 'GET', path)
  if (Array.isArray(res)) return res as Json[]
  const r = res as Json
  const arr = Object.values(r).find(Array.isArray)
  return (arr ?? []) as Json[]
}

const sql = (query: string) => execFileSync('sqlite3', [DB, query]).toString().trim()

/**
 * Refuses anything but an empty or demo-only database: the seed must never mix into real dev data, and a second run
 * would duplicate shifts, FAQ entries and inbox messages.
 */
function assertDemoDatabase() {
  if (!existsSync(DB)) throw new Error(`No database at ${DB}: start the site first (pnpm dev).`)
  const others = Number(sql(`SELECT count(*) FROM users WHERE email NOT LIKE '%@showoff.test';`))
  if (others > 0) {
    throw new Error(`${DB} holds ${others} user(s) that are not demo accounts. The seed only runs on a fresh database: stop the site, run \`pnpm showoff:seed --reset\`, start the site and seed again.`)
  }
  const seeded = Number(sql(`SELECT count(*) FROM users WHERE email = '${ADMIN.email}';`))
  if (seeded > 0) {
    throw new Error(`${DB} is already seeded. To start over: stop the site, run \`pnpm showoff:seed --reset\`, start the site and seed again.`)
  }
}

/** Help center, campaigns, short links and inbox: needs only the admin. */
async function seedContent(admin: Session) {
  // Help center FAQ
  const faq = await call(admin, 'POST', '/api/admin/help-center/categories', { slug: 'volunteering', kind: 'faq', display: 'accordion', name: t('Volunteering', 'Frivillig'), grants: [{ kind: 'public' }] })
  const faqs: [string, string, string, string][] = [
    ['How do I join a crew?', 'Hvordan bliver jeg en del af et hold?', 'Open the operation page and press **Apply**. A coordinator gets back to you within a few days.', 'Åbn operationssiden og tryk **Ansøg**. En koordinator vender tilbage inden for få dage.'],
    ['Do I get a free ticket?', 'Får jeg en gratis billet?', 'Yes: crew who take three shifts get a volunteer ticket for the whole festival.', 'Ja: frivillige, der tager tre vagter, får en frivilligbillet til hele festivalen.'],
    ['Can I swap a shift?', 'Kan jeg bytte en vagt?', 'Release or trade any shift from **My shifts**; a teammate picks it up.', 'Frigiv eller byt en vagt under **Mine vagter**; en på holdet tager den.'],
    ['What is my Frigear ID?', 'Hvad er mit Frigear ID?', 'A QR code on your phone that checks you in at shifts and events.', 'En QR-kode på din telefon, der tjekker dig ind til vagter og events.'],
  ]
  for (const [i, [qEn, qDa, aEn, aDa]] of faqs.entries()) {
    const article = await call(admin, 'POST', '/api/admin/help-center/articles', { categoryId: idOf(faq), slug: `faq-${i + 1}`, title: t(qEn, qDa), body: t(aEn, aDa), sort: i })
    await call(admin, 'POST', `/api/admin/help-center/articles/${idOf(article)}/publish`)
  }
  console.log('✓ help center')

  // Campaign lists and short links
  await call(admin, 'POST', '/api/admin/campaigns/lists', { slug: 'newsletter', name: t('Newsletter', 'Nyhedsbrev'), description: t('News about events and volunteering.', 'Nyt om events og frivilligt arbejde.'), channels: ['email'], signupMode: 'offer' }, [409])
  await call(admin, 'POST', '/api/admin/campaigns/lists', { slug: 'crew-sms', name: t('Crew SMS alerts', 'Crew SMS-beskeder'), channels: ['sms'], public: false }, [409])
  await call(admin, 'POST', '/api/admin/short-links', { url: `${BASE_URL}/operations/summer-gathering-2027`, code: 'crew', title: 'Crew sign-up', track: true }, [409])
  await call(admin, 'POST', '/api/admin/short-links', { url: `${BASE_URL}/events/summer-gathering-2027`, code: 'tickets', title: 'Summer Gathering tickets', track: true }, [409])
  console.log('✓ campaigns + short links')

  // Inbox: the contact form into a mailbox, then a few messages
  const forms = await list(admin, '/api/admin/forms?type=template')
  const template = forms.find(f => f.slug === 'contact-template')
  if (template) {
    const contact = await call(admin, 'POST', `/api/admin/forms/${template.id}/clone`, { type: 'form' }, [409])
    if (contact) await call(admin, 'PATCH', `/api/admin/forms/${idOf(contact)}`, { status: 'published' })
    const mailbox = await call(admin, 'POST', '/api/admin/inbox/mailboxes', { key: 'support', name: t('Support', 'Support'), grants: [{ kind: 'role', role: 'admin' }] }, [409])
    if (mailbox) await call(admin, 'POST', '/api/admin/inbox/channels', { mailboxId: idOf(mailbox), channel: 'form', address: 'contact' })
    const messages = [
      { name: 'Maja Holm', email: 'maja@example.com', subject: 'volunteering', message: 'Hi! Can I join the cocktail bar crew with a friend?' },
      { name: 'Lars Bech', email: 'lars@example.com', subject: 'partnership', message: 'We would love to sponsor the info tent this year.' },
      { name: 'Sofie Krag', email: 'sofie@example.com', subject: 'payment', message: 'I bought two weekend passes but only got one ticket.' },
      { name: 'Emil Thorsen', email: 'emil@example.com', subject: 'support', message: 'How do I change my shift on Saturday?' },
    ]
    for (const answers of messages) await call(null, 'POST', '/api/forms/contact/submit', { answers, locale: 'en' })
    console.log('✓ inbox')
  }
  else {
    console.warn('! contact template not found, inbox left empty')
  }
}

/** Copenhagen wall-clock "HH:mm" for a time `minutes` from now (shift slots are local times). */
const cphTime = (minutes: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Copenhagen', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .format(new Date(Date.now() + minutes * 60_000))
const cphDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Copenhagen' }).format(new Date())
/** The live shift's start: half an hour ago, but never on yesterday (the shift is created on today's date). */
const liveStart = () => {
  const [hours, minutes] = cphTime(0).split(':').map(Number)
  return hours! * 60 + minutes! >= 30 ? cphTime(-30) : '00:00'
}

/** A minimal valid one-page PDF with a line of text. */
function tinyPdf(text: string) {
  const stream = `BT /F1 28 Tf 72 720 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return out
}

async function upload(session: Session, filename: string, type: string, content: string, meta: Json) {
  const form = new FormData()
  form.append('file', new Blob([content], { type }), filename)
  form.append('meta', JSON.stringify(meta))
  const req = new Response(form)
  const body = await req.arrayBuffer()
  const res = await send(`${BASE_URL}/api/admin/documents/files`, {
    method: 'POST',
    headers: { 'cookie': session.cookie, 'content-type': req.headers.get('content-type')!, 'content-length': String(body.byteLength) },
    body,
  })
  if (!res.ok) throw new Error(`upload ${filename} → ${res.status} ${await res.text()}`)
}

interface Volunteer { name: string, email: string, userId: number, session: Session }

/**
 * Documents, a sent campaign, free event tickets (some checked in) and a shift running right now, so the check-in
 * scenes have a live window. Record the check-in scenes within four hours of seeding.
 */
async function seedExtras(admin: Session, volunteers: Volunteer[], operationId: string) {
  const ids: Record<string, string> = existsSync(resolve(AUTH_DIR, 'ids.json')) ? JSON.parse(readFileSync(resolve(AUTH_DIR, 'ids.json'), 'utf8')) : {}
  const star = volunteers.find(v => v.email === VOLUNTEER.email)!

  // Documents: a crew handbook folder everyone signed in can see, and a board folder for staff
  const handbook = await call(admin, 'POST', '/api/admin/documents/folders', { title: t('Crew handbook', 'Crew-håndbog'), description: t('Everything you need before your first shift.', 'Alt du skal vide før din første vagt.'), grants: [{ kind: 'signed-in' }] })
  const handbookId = idOf(handbook)
  await upload(admin, 'bar-handbook.pdf', 'application/pdf', tinyPdf('Bar handbook 2027'), { title: t('Bar handbook 2027', 'Barhåndbog 2027'), description: t('Recipes, prices and closing routines.', 'Opskrifter, priser og lukkerutiner.'), parentId: handbookId, grants: null })
  await upload(admin, 'safety-guide.pdf', 'application/pdf', tinyPdf('Safety and first aid'), { title: t('Safety and first aid', 'Sikkerhed og førstehjælp'), description: t('What to do when something goes wrong.', 'Hvad du gør, når noget går galt.'), parentId: handbookId, grants: null })
  await upload(admin, 'site-map.pdf', 'application/pdf', tinyPdf('Festival site map'), { title: t('Festival site map', 'Kort over festivalpladsen'), description: t('Bars, gates, first aid and crew camp.', 'Barer, indgange, førstehjælp og crew-camp.'), parentId: handbookId, grants: null })
  await upload(admin, 'shift-checklist.md', 'text/markdown', '# Shift checklist\n\n- Check in with your lead\n- Count the till\n- Restock before you leave\n', { title: t('Shift checklist', 'Tjekliste til vagten'), parentId: handbookId, grants: null })
  const board = await call(admin, 'POST', '/api/admin/documents/folders', { title: t('Board', 'Bestyrelsen'), description: t('Minutes and budgets.', 'Referater og budgetter.'), grants: [{ kind: 'role', role: 'admin' }] })
  await upload(admin, 'budget-2027.csv', 'text/csv', 'Item,Amount\nBars,120000\nStage,80000\nCrew food,40000\n', { title: t('Budget 2027', 'Budget 2027'), parentId: idOf(board), grants: null })
  console.log('✓ documents')

  // Campaigns: volunteers sign up for the newsletter, a draft to the list, and a sent shift reminder with results
  const lists = await list(admin, '/api/admin/campaigns/lists')
  const newsletter = lists.find(l => l.slug === 'newsletter')
  if (newsletter) {
    for (const v of volunteers) await call(v.session, 'PATCH', '/api/campaigns/me/subscriptions', { lists: { [String(newsletter.id)]: { email: true } } }, [400, 409])
  }
  await call(admin, 'POST', '/api/admin/campaigns', {
    kind: 'lists',
    name: 'Newsletter: summer is coming',
    channels: ['email'],
    audience: { listIds: newsletter ? [newsletter.id] : [] },
    content: { email: { subject: t('Summer Gathering 2027: tickets are out', 'Sommertræf 2027: billetterne er ude'), body: t('## Summer is coming\n\nTickets for **Summer Gathering 2027** are on sale now. Want to help out? [Join a crew](https://frigear.nu/crew).', '## Sommeren kommer\n\nBilletter til **Sommertræf 2027** er i salg nu. Vil du give en hånd? [Bliv en del af et hold](https://frigear.nu/crew).') } },
  })
  const reminder = await call(admin, 'POST', '/api/admin/campaigns', {
    kind: 'people',
    name: 'Shift reminder: Summer Gathering',
    channels: ['email'],
    audience: { userIds: volunteers.map(v => v.userId) },
    content: { email: { subject: t('Your shifts at Summer Gathering', 'Dine vagter til Sommertræf'), body: t('Hi!\n\nYour shifts are in **My shifts**. Show your pass to your lead when you arrive. See you at the bar!', 'Hej!\n\nDine vagter ligger under **Mine vagter**. Vis dit pas til din holdleder, når du møder ind. Vi ses i baren!') } },
    trackClicks: true,
  })
  await call(admin, 'POST', `/api/admin/campaigns/${idOf(reminder)}/send`)
  ids.campaignId = idOf(reminder)
  console.log('✓ campaigns')

  // Event tickets: crew take the free volunteer ticket; half are checked in at the gate already
  const events = await list(admin, '/api/admin/events?perPage=50')
  const event = events.find(e => e.slug === 'summer-gathering-2027')
  if (event) {
    ids.eventId = String(event.id)
    const detail = await call<Json>(null, 'GET', '/api/events/summer-gathering-2027')
    const types = ((detail?.ticketTypes ?? (detail?.event as Json | undefined)?.ticketTypes) ?? []) as Json[]
    const free = types.find(tt => tt.key === 'volunteer')
    if (free) {
      for (const v of volunteers.slice(0, 10)) await call(v.session, 'POST', '/api/events/summer-gathering-2027/purchase', { ticketTypeId: free.id, locale: 'en' }, [409])
      const tickets = await list(admin, `/api/admin/events/${event.id}/tickets`)
      for (const ticket of tickets.filter(tk => tk.code && tk.status === 'paid').slice(0, 5)) await call(admin, 'POST', '/api/admin/events/check-in', { code: ticket.code }, [409])
      console.log(`✓ event tickets (${tickets.length})`)
    }
    else {
      console.warn('! volunteer ticket type not found, no event tickets')
    }
  }

  // A shift on the main bar running right now, with the star and a few teammates on it
  const teams = await list(admin, '/api/admin/teams?perPage=100')
  const mainBar = teams.find(tm => tm.slug === 'main-bar')!
  const schedules = await list(admin, `/api/admin/shifts/schedules?operationId=${operationId}`)
  const scheduleId = String(schedules[0]!.id)
  await call(admin, 'POST', `/api/admin/shifts/schedules/${scheduleId}/shifts/bulk`, {
    teamId: mainBar.id,
    days: [cphDay()],
    slots: [{ start: liveStart(), end: cphTime(240) }],
    capacity: 8,
    location: { name: 'Main bar' },
    notes: 'Opening shift: count the tills first.',
  })
  await call(admin, 'POST', `/api/admin/shifts/schedules/${scheduleId}/publish`, undefined, [409])
  const all = await list(admin, `/api/admin/shifts/schedules/${scheduleId}/shifts?teamId=${mainBar.id}`)
  // The shift running now (times may be stored in UTC, so a date-prefix match misses one that starts at midnight).
  const running = all.filter((sh) => {
    const start = Date.parse(String(sh.startsAt ?? ''))
    const end = Date.parse(String(sh.endsAt ?? ''))
    return start <= Date.now() && Date.now() < end
  })
  const now = running.at(-1) ?? all.filter(sh => String(sh.startsAt ?? sh.date ?? '').startsWith(cphDay()) || String(sh.day ?? '') === cphDay()).at(-1)
  if (now) {
    const crew = await list(admin, `/api/admin/crew/operations/${operationId}/members`)
    const team = crew.filter(m => String(m.teamId) === String(mainBar.id) && m.crewStatus === 'approved')
    for (const m of team.slice(0, 6)) await call(admin, 'POST', `/api/admin/shifts/${now.id}/assignments`, { userId: Number(m.userId), force: true }, [409])
    const mine = await list(star.session, '/api/shifts/me')
    const live = mine.find(a => String((a.shift as Json).id) === String(now.id))
    if (live) {
      const assignmentId = String((live.assignment as Json).id)
      ids.assignmentId = assignmentId
      ids.teamId = String(mainBar.id)
      const pass = await call<Json>(star.session, 'GET', `/api/shifts/me/${assignmentId}/pass`)
      ids.passCode = String(pass?.code ?? '')
      // Two teammates checked in already, so the lead page shows attendance
      for (const m of team.filter(m => Number(m.userId) !== star.userId).slice(0, 2)) {
        const v = volunteers.find(x => x.userId === Number(m.userId))
        if (!v) continue
        const theirs = (await list(v.session, '/api/shifts/me')).find(a => String((a.shift as Json).id) === String(now.id))
        if (!theirs) continue
        const p = await call<Json>(v.session, 'GET', `/api/shifts/me/${(theirs.assignment as Json).id}/pass`)
        if (p?.code) await call(admin, 'POST', `/api/shifts/teams/${mainBar.id}/check-in`, { code: p.code }, [409])
      }
      console.log(`✓ live shift ${liveStart()}–${cphTime(240)} (record the check-in scenes before it ends)`)
    }
    else {
      console.warn('! the star is not on the live shift')
    }
  }
  else {
    console.warn('! live shift not found')
  }
  writeFileSync(resolve(AUTH_DIR, 'ids.json'), JSON.stringify(ids, null, 2))
}

async function main() {
  if (process.argv.includes('--reset')) {
    // Only ever the demo instance's database and KV (rate-limit counters, caches); stop the site first.
    const data = dirname(dirname(DB))
    for (const dir of [dirname(DB), resolve(data, 'kv')]) rmSync(dir, { recursive: true, force: true })
    console.log(`Deleted the database and KV in ${data}. Start the site (pnpm dev) and run pnpm showoff:seed.`)
    return
  }
  // Warm the server up and run the teams seed (it runs on the first request).
  await send(BASE_URL + '/')
  if (process.argv.includes('--extras')) {
    // Adds documents, campaigns, tickets and a live shift to a database seeded before these existed.
    const admin = await loginAccepted(ADMIN.email)
    const users = await list(admin, '/api/admin/users?perPage=100')
    const people: Volunteer[] = []
    for (const v of VOLUNTEERS) {
      const user = users.find(u => u.email === v.email)
      if (!user) throw new Error(`user ${v.email} not found`)
      people.push({ ...v, userId: Number(user.id), session: await loginAccepted(v.email) })
    }
    const ids = JSON.parse(readFileSync(resolve(AUTH_DIR, 'ids.json'), 'utf8')) as Record<string, string>
    await seedExtras(admin, people, ids.operationId!)
    return
  }
  if (process.argv.includes('--content-only')) {
    // Recovery for a run that stopped after the shifts: adds only the admin-side content.
    await seedContent(await loginAccepted(ADMIN.email))
    return
  }
  assertDemoDatabase()

  // People
  await register(ADMIN.name, ADMIN.email)
  sql(`UPDATE users SET email_verified_at = strftime('%s','now') WHERE email = '${ADMIN.email}';`)
  const admin = await loginAccepted(ADMIN.email)
  saveStorageState('admin', admin)
  console.log('✓ admin')

  const users = await list(admin, '/api/admin/users?perPage=100')
  const volunteers: Volunteer[] = []
  for (const v of VOLUNTEERS) {
    await register(v.name, v.email)
    const fresh = await list(admin, `/api/admin/users?search=${encodeURIComponent(v.email)}`)
    const user = [...fresh, ...users].find(u => u.email === v.email)
    if (!user) throw new Error(`user ${v.email} not found`)
    await call(admin, 'PATCH', `/api/admin/users/${user.id}`, { emailVerified: true })
    volunteers.push({ ...v, userId: Number(user.id), session: await loginAccepted(v.email) })
  }
  saveStorageState('volunteer', volunteers.find(v => v.email === VOLUNTEER.email)!.session)
  saveStorageState('applicant', volunteers.find(v => v.email === APPLICANT.email)!.session)
  console.log(`✓ ${volunteers.length} volunteers`)

  // Events
  const events = [
    {
      slug: 'summer-gathering-2027',
      image: '/images/carousels/home/fgr-sunset-from-tower.jpg',
      name: t('Summer Gathering 2027', 'Sommertræf 2027'),
      description: t('Three days of music, community and good company, run entirely by volunteers.', 'Tre dage med musik, fællesskab og godt selskab, drevet af frivillige.'),
      location: t('Fælledparken, Copenhagen', 'Fælledparken, København'),
      startsAt: at(40, 12),
      endsAt: at(42, 23),
      status: 'published',
      ticketTypes: [
        { key: 'day', name: t('Day ticket', 'Dagsbillet'), price: 25000, capacity: 800, isDefault: true, sortOrder: 1 },
        { key: 'weekend', name: t('Weekend pass', 'Weekendpas'), price: 45000, capacity: 1200, sortOrder: 2, addonGroups: [{ title: t('Extras', 'Tilvalg'), multiple: true, addons: [{ label: t('Camping spot', 'Campingplads'), price: 10000 }, { label: t('Festival T-shirt', 'Festival T-shirt'), price: 15000 }] }] },
        { key: 'volunteer', name: t('Volunteer ticket', 'Frivilligbillet'), price: 0, sortOrder: 3, description: t('Free for crew who work three shifts.', 'Gratis for frivillige, der tager tre vagter.') },
      ],
    },
    {
      slug: 'volunteer-kickoff-2027',
      image: '/images/carousels/home/jeppek-frigear-grill.png',
      name: t('Volunteer kick-off party', 'Frivillig-kickoff'),
      description: t('Meet your crew, learn the ropes and get your wristband.', 'Mød dit hold, lær det vigtigste og få dit armbånd.'),
      location: t('Frigear HQ, Copenhagen', 'Frigear HQ, København'),
      startsAt: at(20, 17),
      endsAt: at(20, 22),
      status: 'published',
      ticketTypes: [{ key: 'free', name: t('Free entry', 'Gratis adgang'), price: 0, maxPerUser: 1, isDefault: true }],
    },
    {
      slug: 'general-assembly-2027',
      image: '/images/carousels/home/container-lift-office-1.png',
      name: t('General assembly 2027', 'Generalforsamling 2027'),
      description: t('Every volunteer can come and vote.', 'Alle frivillige kan komme og stemme.'),
      location: t('Frigear HQ, Copenhagen', 'Frigear HQ, København'),
      startsAt: at(60, 18),
      status: 'published',
      ticketTypes: [{ key: 'member', name: t('Attendee', 'Deltager'), price: 0, isDefault: true }],
    },
  ]
  let mainEventId: string | null = null
  for (const e of events) {
    const created = await call(admin, 'POST', '/api/admin/events', e, [409])
    if (created && e.slug === 'summer-gathering-2027') mainEventId = idOf(created)
  }
  console.log('✓ events')

  // Operation with teams
  const opBody = {
    slug: 'summer-gathering-2027',
    name: t('Summer Gathering 2027', 'Sommertræf 2027'),
    description: t('We run the bars, the info tent and the gates. Join a crew, pick your shifts and get a free ticket.', 'Vi driver barerne, infoteltet og indgangene. Bliv en del af et hold, vælg dine vagter og få en gratis billet.'),
    hostName: 'Frigear',
    startsAt: at(40, 10),
    endsAt: at(42, 23),
    location: { name: 'Fælledparken', address: 'Fælledparken, 2100 København Ø', point: { lat: 55.7006, lng: 12.5695 } },
    public: true,
    ...(mainEventId ? { eventId: mainEventId } : {}),
  }
  const operationId = await ensure(admin, '/api/admin/operations', opBody, '/api/admin/operations', r => r.slug === opBody.slug)
  writeFileSync(resolve(AUTH_DIR, 'ids.json'), JSON.stringify({ operationId }, null, 2))
  await call(admin, 'POST', `/api/admin/operations/${operationId}/status`, { status: 'active' }, [409])

  const teamDefs = [
    { slug: 'main-bar', name: t('Main bar', 'Hovedbaren'), description: t('The big bar by the main stage.', 'Den store bar ved hovedscenen.'), capacity: 24 },
    { slug: 'cocktail-bar', name: t('Cocktail bar', 'Cocktailbaren'), description: t('Shaken, stirred and served with a smile.', 'Rystet, rørt og serveret med et smil.'), capacity: 12 },
    { slug: 'info-tent', name: t('Info tent', 'Infoteltet'), description: t('Help guests find their way.', 'Hjælp gæsterne med at finde vej.'), capacity: 8 },
  ]
  const teams: string[] = []
  for (const team of teamDefs) {
    teams.push(await ensure(admin, '/api/admin/teams', { ownerType: 'operation', ownerId: operationId, kind: 'bar', public: true, ...team }, '/api/admin/teams?perPage=100', r => r.slug === team.slug))
  }
  console.log('✓ operation + teams')

  // Crew application form, then the volunteers apply and get approved into the teams
  const formId = await ensure(admin, '/api/admin/forms', {
    slug: 'crew-summer-gathering-2027',
    name: 'Crew application: Summer Gathering',
    status: 'published',
    definition: {
      mode: 'single',
      storage: 'db',
      access: { auth: 'user' },
      steps: [{
        id: 'apply',
        fields: [
          { key: 'phone', type: 'tel', label: t('Phone', 'Telefon') },
          { key: 'motivation', type: 'textarea', required: true, label: t('Why do you want to join?', 'Hvorfor vil du være med?') },
        ],
      }],
    },
  }, '/api/admin/forms', r => r.slug === 'crew-summer-gathering-2027')
  await call(admin, 'PUT', `/api/admin/crew/operations/${operationId}/settings`, { formId, defaultTeamId: teams[0], waitlist: true })
  const motivations = ['I love the community and want to give back.', 'Bartending is my thing!', 'Met great friends here last year.', 'Want to try something new this summer.']
  for (const [i, v] of volunteers.entries()) {
    if (v.email === VOLUNTEER.email || v.email === APPLICANT.email) continue // the star is added below; the applicant applies on camera
    await call(v.session, 'POST', '/api/forms/crew-summer-gathering-2027/submit', { answers: { phone: `+45 2${String(1000000 + i * 7919).slice(0, 7)}`, motivation: motivations[i % motivations.length] }, locale: 'en' })
  }
  const members = await list(admin, `/api/admin/crew/operations/${operationId}/members`)
  for (const [i, m] of members.entries()) {
    if (i >= members.length - 2) continue // a couple stay pending for the admin view
    await call(admin, 'POST', `/api/admin/crew/members/${m.id}/approve`, { teamId: teams[i % teams.length], role: i % 5 === 0 ? 'ba' : (i % 2 ? 'bartender' : 'volunteer') })
  }
  // The on-camera volunteer is approved directly, so shifts are theirs to take
  const star = volunteers.find(v => v.email === VOLUNTEER.email)!
  await call(admin, 'POST', `/api/admin/crew/operations/${operationId}/members`, { userId: star.userId, teamId: teams[0], role: 'bartender' }, [409])
  console.log(`✓ crew (${members.length} applications)`)

  // Shifts: three days, three slots per team, published, with assignments
  const schedule = await call(admin, 'POST', '/api/admin/shifts/schedules', { operationId, name: t('Festival shifts', 'Festivalvagter'), handover: 'both', approval: 'peer', guards: { maxShiftsPerDay: 2, minRestHours: 4 } })
  const scheduleId = idOf(schedule)
  for (const teamId of teams) {
    await call(admin, 'POST', `/api/admin/shifts/schedules/${scheduleId}/shifts/bulk`, {
      teamId,
      days: [day(40), day(41), day(42)],
      slots: [{ start: '12:00', end: '17:00' }, { start: '17:00', end: '22:00' }, { start: '22:00', end: '02:00' }],
      capacity: 6,
    })
  }
  await call(admin, 'POST', `/api/admin/shifts/schedules/${scheduleId}/publish`)
  const crew = await list(admin, `/api/admin/crew/operations/${operationId}/members`)
  for (const teamId of teams) {
    const shifts = await list(admin, `/api/admin/shifts/schedules/${scheduleId}/shifts?teamId=${teamId}`)
    const teamCrew = crew.filter(m => String(m.teamId) === teamId && m.crewStatus === 'approved')
    for (const [i, shift] of shifts.entries()) {
      for (const m of teamCrew.slice(i % 3, (i % 3) + 3)) {
        await call(admin, 'POST', `/api/admin/shifts/${shift.id}/assignments`, { userId: Number(m.userId) }, [409])
      }
    }
  }
  // The star releases one shift so the swap market has something in it
  const mine = await list(star.session, '/api/shifts/me')
  if (mine[0]) await call(star.session, 'POST', `/api/shifts/me/${(mine[0].assignment as Json).id}/swap`, { kind: 'release' }, [409, 400])
  console.log('✓ shifts')

  await seedContent(admin)
  await seedExtras(admin, volunteers, operationId)

  console.log('Done. Sessions saved in apps/showoff/.auth/')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
