/**
 * Records one clip per scene (`scenes.ts`) from the running demo site into `public/clips/<id>.webm`, and writes
 * `public/clips/manifest.json` for the composition.
 *
 *   pnpm showoff:record                 every scene
 *   pnpm showoff:record --only events   scenes whose id contains "events"
 *   pnpm showoff:record --shots         a screenshot per scene instead of a clip (to check pages)
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { BASE_URL } from './config'
import { scenes, type Actions, type Role, type Scene } from './scenes'

const here = dirname(fileURLToPath(import.meta.url))
const CLIPS = resolve(here, '../public/clips')
const AUTH = resolve(here, '../.auth')
const SIZE = { width: 1920, height: 1080 }
const FPS = 30

const args = process.argv.slice(2)
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined
const shots = args.includes('--shots')

/** Hides dev chrome and draws a cursor that follows the (real) mouse events Playwright sends. */
const PAGE_SETUP = `
(() => {
  const css = '#nuxt-devtools-container, nuxt-devtools-frame, vite-error-overlay, nuxt-error-overlay, nuxt-error-overlay-badge, #vue-tracer-overlay, devframes-dock-embedded, nuxt-devtools-inspect-panel, .nuxt-loading-indicator { display: none !important; } html { scroll-behavior: auto !important; }'
  const install = () => {
    if (document.getElementById('showoff-cursor')) return
    const style = document.createElement('style')
    style.textContent = css
    document.head.appendChild(style)
    const cursor = document.createElement('div')
    cursor.id = 'showoff-cursor'
    cursor.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M4 2l16 9.5-7 1.6L9.6 20z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
    Object.assign(cursor.style, { position: 'fixed', left: '0', top: '0', zIndex: '2147483647', pointerEvents: 'none', transform: 'translate(-100px,-100px)', transition: 'scale 120ms ease' })
    document.documentElement.appendChild(cursor)
    window.addEventListener('mousemove', e => { cursor.style.transform = 'translate(' + (e.clientX - 4) + 'px,' + (e.clientY - 2) + 'px)' }, true)
    window.addEventListener('mousedown', () => { cursor.style.scale = '0.82' }, true)
    window.addEventListener('mouseup', () => { cursor.style.scale = '1' }, true)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install)
  else install()
})()
`

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** Default zoom when the cursor points at something. */
const POINT_ZOOM = 1

export interface Track {
  /** Camera keyframes: the camera arrives at (x, y, z) at clip frame `t`. */
  camera: Array<{ t: number, x: number, y: number, z: number }>
  /** URL bar changes at clip frame `t`. */
  paths: Array<{ t: number, path: string }>
  /** Feature labels shown next to the cursor from `t` to `until`, at (x, y) of the page. */
  notes: Array<{ t: number, until: number, x: number, y: number, text: string, place?: Place }>
  /** Where an element was at clip frame `t` (0..1 of the page): the composition draws the check-in phone over it. */
  spots: Array<{ t: number, x: number, y: number, w: number, h: number }>
}

/** Where a label sits around the cursor: right or left, below, above or level with it. */
type Place = 'rb' | 'lb' | 'ra' | 'la' | 'rm' | 'lm'
const PLACES: Place[] = ['rb', 'ra', 'lb', 'la', 'rm', 'lm']

/** The video draws the page CONTENT_WIDTH (1560) wide; label offsets below are in those pixels, as in ClipView's Note. */
const VIDEO_SCALE = 1560 / SIZE.width

/**
 * Picks the place where the label hides the least of the page: open menus, dialogs and the element being pointed at
 * count most, then other controls, then text. Run after any click, so a menu it opens is kept clear.
 */
async function placeNote(page: Page, at: { x: number, y: number }, text: string, cam: { x: number, y: number, z: number }): Promise<Place> {
  const k = VIDEO_SCALE * cam.z
  const width = (64 + text.length * 15) / k
  const height = 62 / k
  const rects = PLACES.map((place) => {
    const left = place[0] === 'r' ? at.x + 34 / k : at.x - 20 / k - width
    const top = place[1] === 'b' ? at.y + 22 / k : place[1] === 'a' ? at.y - 86 / k : at.y - 31 / k
    return { place, left, top, width, height }
  })
  // The part of the page the camera shows when it is zoomed onto (cam.x, cam.y).
  const viewWidth = SIZE.width / cam.z
  const viewHeight = SIZE.height / cam.z
  const view = {
    left: Math.min(Math.max(cam.x * SIZE.width - viewWidth / 2, 0), SIZE.width - viewWidth),
    top: Math.min(Math.max(cam.y * SIZE.height - viewHeight / 2, 0), SIZE.height - viewHeight),
    width: viewWidth,
    height: viewHeight,
  }
  // tsx keeps function names with an `__name` helper that the page does not have.
  await page.evaluate('window.__name = window.__name || (fn => fn)')
  const scores = await page.evaluate(({ rects, at, view }) => {
    type Box = { left: number, top: number, width: number, height: number }
    const overlap = (a: Box, b: Box) =>
      Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left))
      * Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top))
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' ? r : null
    }
    const weighted: Array<[Box, number]> = []
    const collect = (selector: string, weight: number) => {
      for (const el of document.querySelectorAll(selector)) {
        const r = visible(el)
        if (r) weighted.push([{ left: r.left, top: r.top, width: r.width, height: r.height }, weight])
      }
    }
    collect('[role="menu"], [role="listbox"], [role="dialog"], [role="tooltip"], [data-reka-popper-content-wrapper], [data-sonner-toast], li[data-sonner-toast]', 8)
    collect('a, button, input, textarea, select, [role="menuitem"], [role="option"], [role="tab"]', 1)
    collect('h1, h2, h3, h4, p, td, th, label, img, svg', 0.35)
    const target = document.elementFromPoint(at.x, at.y)?.closest('a, button, input, textarea, select, [role], tr, li')
    const targetBox = target && visible(target)
    if (targetBox) weighted.push([{ left: targetBox.left, top: targetBox.top, width: targetBox.width, height: targetBox.height }, 10])
    return rects.map((rect, order) => {
      const area = rect.width * rect.height
      const hidden = weighted.reduce((sum, [box, weight]) => sum + weight * overlap(rect, box) / area, 0)
      const offscreen = 1 - overlap(rect, view) / area
      return hidden + offscreen * 50 + order * 0.05
    })
  }, { rects, at, view })
  return rects[scores.indexOf(Math.min(...scores))]!.place
}

/** `clock()` gives the current clip frame (0 = the first frame after the trimmed page load). */
function actions(page: Page, clock: () => number, track: Track): Actions {
  let mouse = { x: SIZE.width * 0.62, y: SIZE.height * 0.55 }
  let cam = { x: 0.5, y: 0.5, z: 1 }
  const wait = (ms: number) => page.waitForTimeout(ms)
  const camera = (x: number, y: number, z: number, at = clock()) => {
    cam = { x, y, z }
    track.camera.push({ t: Math.round(at), x: +x.toFixed(3), y: +y.toFixed(3), z })
  }
  const note = (text: string | undefined, hold: number) => {
    if (!text) return undefined
    const t = Math.round(clock())
    const entry: Track['notes'][number] = { t, until: t + Math.round((hold / 1000) * FPS), x: +(mouse.x / SIZE.width).toFixed(3), y: +(mouse.y / SIZE.height).toFixed(3), text }
    track.notes.push(entry)
    return entry
  }
  const place = async (entry: Track['notes'][number] | undefined) => {
    if (entry) entry.place = await placeNote(page, mouse, entry.text, cam)
  }
  const moveTo = async (target: string, ms: number, zoom: number | undefined) => {
    const el = page.locator(target).filter({ visible: true }).first()
    if (!(await el.count())) {
      console.warn(`  ! nothing visible matches ${target}`)
      return false
    }
    await el.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {})
    const box = await el.boundingBox()
    if (!box) return false
    const to = { x: box.x + Math.min(box.width / 2, 80), y: box.y + box.height / 2 }
    const steps = Math.max(10, Math.round(ms / (1000 / 60)))
    const from = mouse
    const startFrame = clock()
    for (let i = 1; i <= steps; i++) {
      const k = ease(i / steps)
      await page.mouse.move(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k)
      await wait(1000 / 60)
    }
    mouse = to
    const z = zoom ?? POINT_ZOOM
    // The camera eases in while the cursor travels, and lands with it.
    if (z !== cam.z || z > 1) {
      if (track.camera.length === 0 || track.camera.at(-1)!.t < startFrame - 1) camera(cam.x, cam.y, cam.z, startFrame)
      camera(to.x / SIZE.width, to.y / SIZE.height, z)
    }
    return true
  }
  const click = async () => {
    await page.mouse.down()
    await wait(90)
    await page.mouse.up()
  }
  return {
    wait,
    scroll: async (dy, ms) => {
      if (cam.z !== 1) {
        camera(cam.x, cam.y, cam.z)
        await wait(150)
        camera(0.5, 0.5, 1, clock() + 20)
      }
      const steps = Math.max(1, Math.round(ms / (1000 / 60)))
      let done = 0
      for (let i = 1; i <= steps; i++) {
        const target = Math.round(dy * ease(i / steps))
        await page.evaluate(d => window.scrollBy(0, d), target - done)
        done = target
        await wait(1000 / 60)
      }
    },
    point: async (target, options = {}) => {
      const ok = await moveTo(target, options.ms ?? 1000, options.zoom)
      const entry = ok ? note(options.note, options.hold ?? 2600) : undefined
      if (ok && options.click) {
        await click()
        // Place the label once whatever the click opens (a menu, a dialog) is on screen.
        await wait(250)
      }
      await place(entry)
      return ok
    },
    navigate: async (target, options = {}) => {
      const before = page.url()
      const ok = await moveTo(target, options.ms ?? 1000, options.zoom)
      if (!ok) return false
      await place(note(options.note, 1700))
      await wait(options.note ? 1200 : 300)
      await click()
      await page.waitForURL(url => url.toString() !== before, { timeout: 15_000 }).catch(() => console.warn(`  ! ${target} did not navigate`))
      // Pull back out while the next page comes in.
      camera(cam.x, cam.y, cam.z)
      camera(0.5, 0.5, 1, clock() + 30)
      track.paths.push({ t: Math.round(clock()), path: new URL(page.url()).pathname })
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
      return true
    },
    zoom: async (z, target) => {
      if (target) return moveTo(target, 1100, z)
      camera(cam.x, cam.y, cam.z)
      camera(z === 1 ? 0.5 : cam.x, z === 1 ? 0.5 : cam.y, z, clock() + 30)
      return true
    },
    type: async (text) => {
      await page.keyboard.type(text, { delay: 50 })
    },
    paste: async (text) => {
      await page.keyboard.insertText(text)
    },
    spot: async (target) => {
      const box = await page.locator(target).filter({ visible: true }).first().boundingBox().catch(() => null)
      if (!box) return console.warn(`  ! nothing visible matches ${target}`)
      const round = (v: number) => +v.toFixed(4)
      track.spots.push({ t: Math.round(clock()), x: round(box.x / SIZE.width), y: round(box.y / SIZE.height), w: round(box.width / SIZE.width), h: round(box.height / SIZE.height) })
    },
  }
}

type State = Awaited<ReturnType<BrowserContext['storageState']>>

/** Every context: English, dev chrome hidden, and the dev-only hints reporter (it errors on screen) blocked. */
async function newContext(browser: Browser, storageState: State | string | undefined, video?: string) {
  const context = await browser.newContext({ viewport: SIZE, storageState, locale: 'en-GB', permissions: ['camera'], ...(video ? { recordVideo: { dir: video, size: SIZE } } : {}) })
  await context.addInitScript(PAGE_SETUP)
  await context.route('**/__nuxt_hints/**', route => route.fulfill({ status: 204, body: '' }))
  return context
}

function storageFor(role: Role) {
  if (role === 'anon') return undefined
  const file = resolve(AUTH, `${role}.json`)
  if (!existsSync(file)) throw new Error(`Missing ${file}: run pnpm showoff:seed first`)
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** A context per role whose cookie banner has been answered (on a warm-up visit), reused for every scene. */
async function consentedState(browser: Browser, role: Role) {
  const context = await newContext(browser, storageFor(role))
  const page = await context.newPage()
  await page.goto(`${BASE_URL}/en`, { waitUntil: 'networkidle' })
  const reject = page.getByRole('button', { name: /reject|necessary only|only necessary|decline/i }).first()
  if (await reject.count()) await reject.click()
  else console.warn('  ! no cookie banner button found')
  await page.waitForTimeout(300)
  const state = await context.storageState()
  await context.close()
  return state
}

const PASS_CARD = resolve(CLIPS, 'pass-qr.png')

/**
 * The fake camera of the check-in scanner: the volunteer's real pass QR (from the API) on a white card, out of view for
 * two seconds, then sliding up into the middle of a dim, slightly noisy frame and held there, the way a phone is held up
 * to the lead. Also saves the card as `pass-qr.png`, which the composition shows on the lead's phone.
 */
async function cameraFeed(browser: Browser) {
  const context = await newContext(browser, storageFor('volunteer'))
  const answer = await context.request.get(`${BASE_URL}/api/shifts/me/${ids.assignmentId}/pass`)
  const { svg } = await answer.json() as { svg?: string }
  if (!svg) throw new Error('No pass QR for the live shift: run pnpm showoff:seed first')
  const page = await context.newPage()
  await page.setContent(`<style>body{margin:0;background:transparent}#card svg{width:100%;height:100%;display:block}</style><div id="card" style="display:inline-block;padding:32px;background:#fff;border-radius:28px"><div style="width:420px;height:420px">${svg}</div></div>`)
  await page.locator('#card').screenshot({ path: PASS_CARD, omitBackground: true })
  await context.close()

  const feed = join(tmpdir(), 'showoff-camera.y4m')
  const y = 'if(lt(t,2),H,max((H-h)/2+5*sin(t*2.1),H-(t-2)*650))'
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=0x2a2c35:s=640x480:r=30:d=8',
    '-loop', '1', '-i', PASS_CARD,
    '-filter_complex', `[0]noise=alls=10:allf=t,vignette[bg];[1]scale=290:-1[card];[bg][card]overlay=x='(W-w)/2+7*sin(t*1.7)':y='${y}':shortest=1,format=yuv420p`,
    '-t', '8', '-f', 'yuv4mpegpipe', feed])
  return feed
}

async function settle(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'networkidle', timeout: 120_000 })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(400)
}

const ids: Record<string, string> = existsSync(resolve(AUTH, 'ids.json')) ? JSON.parse(readFileSync(resolve(AUTH, 'ids.json'), 'utf8')) : {}
const localPath = (path: string) => `/en${path === '/' ? '' : path.replace(/\{(\w+)\}/g, (_, key: string) => ids[key] ?? key)}`

async function recordScene(browser: Browser, scene: Scene, state: State) {
  const url = BASE_URL + localPath(scene.path)

  // Warm-up: the first visit compiles the page (and the pages it navigates to) in dev, which must not show on camera.
  const warm = await newContext(browser, state)
  const warmPage = await warm.newPage()
  for (const path of [scene.path, ...(scene.warm ?? [])]) await settle(warmPage, BASE_URL + localPath(path))
  await warm.close()

  if (shots) {
    const context = await newContext(browser, state)
    const page = await context.newPage()
    await settle(page, url)
    mkdirSync(resolve(CLIPS, 'shots'), { recursive: true })
    await page.screenshot({ path: resolve(CLIPS, 'shots', `${scene.id}.png`), fullPage: true })
    await context.close()
    return null
  }

  const tmp = resolve(CLIPS, `.tmp-${scene.id}`)
  rmSync(tmp, { recursive: true, force: true })
  const context = await newContext(browser, state, tmp)
  const page = await context.newPage()
  const started = Date.now()
  await settle(page, url)
  const loadMs = Date.now() - started
  const track: Track = { camera: [], paths: [], notes: [], spots: [] }
  const clock = () => ((Date.now() - started - loadMs) / 1000) * FPS
  await scene.play(page, actions(page, clock, track))
  const video = page.video()
  await context.close()
  const raw = await video!.path()

  // Trim the page load off the start so the clip opens on a finished page.
  const out = resolve(CLIPS, `${scene.id}.webm`)
  const trimmed = resolve(tmp, 'trimmed.webm')
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(loadMs / 1000), '-i', raw, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '24', '-row-mt', '1', '-an', trimmed])
  renameSync(trimmed, out)
  rmSync(tmp, { recursive: true, force: true })
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]).toString().trim())
  return { durationInFrames: Math.round(seconds * FPS), path: localPath(scene.path).replace(/\?.*$/, ''), ...track }
}

async function main() {
  mkdirSync(CLIPS, { recursive: true })
  const manifestPath = resolve(CLIPS, 'manifest.json')
  const manifest: Record<string, unknown> = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}
  const selected = scenes.filter(s => !only || s.id.includes(only))
  const browser = await chromium.launch()
  // Scenes with a camera record in a second browser whose camera plays the generated pass feed.
  let cameraBrowser: Browser | undefined
  const states = new Map<Role, State>()
  for (const scene of selected) {
    if (!states.has(scene.role)) states.set(scene.role, await consentedState(browser, scene.role))
    if (scene.camera && !cameraBrowser) {
      const feed = await cameraFeed(browser)
      cameraBrowser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${feed}`] })
    }
    process.stdout.write(`● ${scene.id} … `)
    const entry = await recordScene(scene.camera ? cameraBrowser! : browser, scene, states.get(scene.role)!)
    if (entry) {
      manifest[scene.id] = entry
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
    }
    console.log(entry ? `${(entry.durationInFrames / FPS).toFixed(1)} s` : 'shot')
  }
  await browser.close()
  await cameraBrowser?.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
