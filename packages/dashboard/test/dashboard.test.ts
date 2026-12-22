import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'

const page = async (path: string, headers: Record<string, string> = {}) => (await fetch(path, { headers })).text()
/** The rendered markup, without the payload (which carries every item's widget data before the platform filter). */
const rendered = (html: string) => html.slice(0, html.indexOf('<script type="application/json"'))
/** Item ids in the order the frames appear in the HTML (attributes only, not the rules of the dashboard's stylesheet). */
const frames = (html: string) => [...html.matchAll(/ data-dashboard-item="([^"]+)"/g)].map(match => match[1])
/** The rule of the dashboard's stylesheet (in the head) for an item's frame, such as `--c4:2;--r4:1;…` or `display:none`. */
const rule = (html: string, id: string) => html.match(new RegExp(`\\[data-dashboard-item="${id.replace('.', '\\.')}"\\]\\{([^}]*)\\}`))?.[1] ?? ''
/** The CSS variables an item's frame is placed with (`--c4`, `--w4`...), from the dashboard's stylesheet. */
const placement = (html: string, id: string) =>
  Object.fromEntries([...rule(html, id).matchAll(/--([a-z]\d):(\d+)/g)].map(match => [match[1], Number(match[2])]))

describe('dashboard (two modules, one dashboard)', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)) })

  it('renders both modules\' items in registered order, with props and the page context', async () => {
    const html = await $fetch<string>('/')
    expect(frames(html)).toEqual(['shifts.next', 'faq.latest', 'faq.web', 'faq.with-shifts', 'shifts.hours', 'shifts.optional'])
    expect(html).toContain('item-next-shift:Saturday:volunteer')
    expect(html).toContain('item-faq')
    // The title falls back to `title` when `titleKey` cannot be translated.
    expect(html).toContain('Latest answers')
  })

  it('hides an item whose permission the viewer lacks, shows it to one who has it', async () => {
    expect(await page('/')).not.toContain('item-staff')
    const allowed = await page('/', { 'x-test-permissions': 'shifts:manage' })
    expect(frames(allowed)).toEqual(['shifts.next', 'faq.latest', 'shifts.staff', 'faq.web', 'faq.with-shifts', 'shifts.hours', 'shifts.optional'])
  })

  it('filters by platform: web-only items show on the web, mobile-only items do not', async () => {
    const html = rendered(await page('/'))
    expect(html).toContain('item-web-only')
    expect(html).not.toContain('item-mobile-only')
  })

  it('ships only the items whose `when.module` is installed', async () => {
    const html = await page('/')
    expect(rendered(html)).toContain('item-when-present')
    // Dropped at build time: not even in the payload.
    expect(html).not.toContain('item-when-absent')
  })

  it('hands an item its settings through useDashboardItem', async () => {
    expect(rendered(await page('/'))).toContain('item-hours:month')
    const layout = { order: [], hidden: [], collapsed: [], settings: { 'shifts.hours': { range: 'year' } } }
    expect(rendered(await page('/', { 'x-test-layout': JSON.stringify(layout) }))).toContain('item-hours:year')
  })

  it('keeps an optional item out of the server-rendered grid, title included, while its content still renders', async () => {
    const html = rendered(await page('/'))
    // Hidden by the dashboard's stylesheet, not on the element, so the browser renders the same HTML.
    expect(rule(html, 'shifts.optional')).toBe('display:none')
    expect(html.match(/<div[^>]*data-dashboard-item="shifts\.optional"[^>]*>/)?.[0]).not.toContain('display:none')
    // Rendered (hidden) so the client can check it for content and show the frame.
    expect(html).toContain('item-optional')
    // A regular item is shown from the start.
    expect(rule(html, 'shifts.hours')).not.toContain('display:none')
  })

  it('applies the user\'s layout: order, hidden and collapsed items', async () => {
    const layout = { order: ['faq.web', 'shifts.next'], hidden: ['faq.latest'], collapsed: ['faq.with-shifts'] }
    const html = rendered(await page('/', { 'x-test-layout': JSON.stringify(layout) }))
    // Items missing from `order` follow their registered predecessor: `faq.with-shifts` (then `shifts.hours`) after
    // `faq.web`.
    expect(frames(html)).toEqual(['faq.web', 'faq.with-shifts', 'shifts.hours', 'shifts.optional', 'shifts.next'])
    expect(html).not.toContain('item-faq')
    // Collapsed: the frame and its title stay, the content is not rendered.
    expect(html).toContain('Expand With shifts')
    expect(html).not.toContain('item-when-present')
  })

  it('packs the shown items in order, shrinking to fit a row and growing to fill one', async () => {
    const html = rendered(await page('/'))
    // Four columns: Next shift | Latest answers (span 2) | Web only, then With shifts | Hours worked (2, up to 4) grown to 3.
    // Placements are in tracks, three to a column.
    expect(placement(html, 'faq.latest')).toMatchObject({ c4: 4, r4: 1, w4: 6, h4: 1 })
    expect(placement(html, 'shifts.hours')).toMatchObject({ c4: 4, r4: 2, w4: 9, h4: 1 })
    // Two columns halve every width: Latest answers (half a row) sits beside Next shift.
    expect(placement(html, 'faq.latest')).toMatchObject({ c2: 4, r2: 1, w2: 3 })
    expect(placement(html, 'shifts.hours')).toMatchObject({ c2: 1, r2: 3, w2: 6 })
    // One column: every item across the row.
    expect(placement(html, 'faq.latest')).toMatchObject({ w1: 2 })
    // Every row holds an expanded item: at least 7rem tall.
    expect(html).toContain('--rows4:minmax(7rem,auto) minmax(7rem,auto)')
    // The optional item is not shown yet, so it takes no place.
    expect(placement(html, 'shifts.optional')).not.toHaveProperty('c4')
  })

  it('applies the user\'s item sizes, within the item\'s bounds, and keeps a user-sized width', async () => {
    // Latest answers has no `minCols`/`maxCols`, so a width of 1 is kept at its 2 columns.
    const layout = { order: [], hidden: [], collapsed: [], sizes: { 'faq.latest': { cols: 1, rows: 2 }, 'shifts.hours': { cols: 2 } } }
    const html = rendered(await page('/', { 'x-test-layout': JSON.stringify(layout) }))
    expect(placement(html, 'faq.latest')).toMatchObject({ c4: 4, r4: 1, w4: 6, h4: 2 })
    // Too wide for the cell left beside the two-row Latest answers, and not grown to fill its own row.
    expect(placement(html, 'shifts.hours')).toMatchObject({ c4: 1, r4: 3, w4: 6, h4: 1 })
  })

  it('lets a page lay out the same items itself with useDashboard', async () => {
    const html = rendered(await page('/custom', { 'x-test-layout': JSON.stringify({ order: [], hidden: ['faq.web'], collapsed: [] }) }))
    expect(html).toContain('Custom layout')
    // The first item is drawn with its frame, the rest as the page's own list.
    expect(html.slice(html.indexOf('data-custom-featured'))).toContain('item-next-shift:Saturday:nobody')
    const listed = [...html.matchAll(/custom:([^:<]+):([^<]*)</g)].map(match => match[1])
    expect(listed).toEqual(['faq.latest', 'faq.with-shifts', 'shifts.hours', 'shifts.optional'])
    expect(html).toContain('hidden:faq.web')
    expect(html).not.toContain('item-staff')
  })

  it('draws the app\'s sections on the Home tab, not the items of a dashboard named `home`', async () => {
    const html = rendered(await $fetch<string>('/home-tab'))
    expect(html).toContain('section-of-app')
    expect(html).not.toContain('item-of-hub')
  })

  it('has no hub without @frigear-nu/auth', async () => {
    expect((await fetch('/dashboard')).status).toBe(404)
  })
})
