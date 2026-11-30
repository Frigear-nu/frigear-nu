import { describe, expect, it, vi } from 'vitest'
import type { Nuxt } from '@nuxt/schema'
import type { DashboardExtendContext, DashboardItem } from '../../src/types'
import { resolveHub } from '../../src/runtime/shared/hub'
import { extendDashboard, getDashboardItems } from '../../src/runtime/utils/dashboard'
import { extendHubDashboard, resolveHubDashboardName } from '../../src/runtime/utils/hub'

describe('resolveHub (settings.pages.home, settings.home.dashboard)', () => {
  it('is on at /dashboard with the `home` dashboard by default, when Auth is installed', () => {
    expect(resolveHub(undefined, { auth: true })).toEqual({ path: '/dashboard', dashboard: 'home' })
    expect(resolveHub({ pages: { home: true } }, { auth: true })).toEqual({ path: '/dashboard', dashboard: 'home' })
  })

  it('takes a path and a dashboard name', () => {
    expect(resolveHub({ pages: { home: '/me' }, home: { dashboard: 'crew.home' } }, { auth: true }))
      .toEqual({ path: '/me', dashboard: 'crew.home' })
    expect(resolveHub({ pages: { home: 'hub' } }, { auth: true })?.path).toBe('/hub')
  })

  it('is off with `false`, and without Auth', () => {
    expect(resolveHub({ pages: { home: false } }, { auth: true })).toBeUndefined()
    expect(resolveHub(undefined, { auth: false })).toBeUndefined()
    expect(resolveHub({ pages: { home: '/me' } }, { auth: false })).toBeUndefined()
  })
})

describe('resolveHubDashboardName (for modules adding hub items)', () => {
  const nuxt = (dashboard?: unknown) => ({ options: { dashboard } }) as unknown as Nuxt

  it('is `home` by default, and the configured `settings.home.dashboard` otherwise', () => {
    expect(resolveHubDashboardName(nuxt())).toBe('home')
    expect(resolveHubDashboardName(nuxt({ settings: { pages: { home: '/me' } } }))).toBe('home')
    expect(resolveHubDashboardName(nuxt({ settings: { home: { dashboard: 'crew.home' } } }))).toBe('crew.home')
    expect(resolveHubDashboardName(nuxt(false))).toBe('home')
  })
})

describe('extendHubDashboard (items on the hub, decided once every module is set up)', () => {
  type Extend = (name: string, items: DashboardItem | DashboardItem[]) => void
  type Handler = (extend: Extend, context: DashboardExtendContext) => void
  // A stand-in `nuxt` that keeps the `dashboard:extend` handlers; `done` calls them as the module does in `modules:done`.
  const createNuxt = () => {
    const handlers: Handler[] = []
    const nuxt = { options: {}, callHook: vi.fn(), hooks: { hook: (_name: string, fn: Handler) => handlers.push(fn) } } as unknown as Nuxt
    const done = (context: DashboardExtendContext) => handlers.forEach(fn => fn((name, items) => extendDashboard(nuxt, name, items), context))
    return { nuxt, done }
  }
  const items: DashboardItem[] = [{ id: 'shifts.next', component: '/abs/NextShift.vue', title: 'My next shift' }]

  it('adds the items to the hub\'s dashboard', () => {
    const { nuxt, done } = createNuxt()
    extendHubDashboard(nuxt, items, { except: 'crew.home' })
    // Nothing until the dashboard module calls the hook.
    expect(getDashboardItems(nuxt)).toEqual({})
    done({ hub: 'home' })
    expect(getDashboardItems(nuxt)).toEqual({ home: [{ id: 'shifts.next', title: 'My next shift' }] })
  })

  it('adds nothing without a hub, or when the hub draws the `except` dashboard', () => {
    const none = createNuxt()
    extendHubDashboard(none.nuxt, items)
    none.done({})
    expect(getDashboardItems(none.nuxt)).toEqual({})

    const same = createNuxt()
    extendDashboard(same.nuxt, 'crew.home', items)
    extendHubDashboard(same.nuxt, items, { except: 'crew.home' })
    same.done({ hub: 'crew.home' })
    expect(getDashboardItems(same.nuxt)).toEqual({ 'crew.home': [{ id: 'shifts.next', title: 'My next shift' }] })
  })
})
