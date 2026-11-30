import { describe, expect, it, vi } from 'vitest'
import { resolveChrome, type ChromeInput } from '../../src/runtime/shared/chrome'
import { createNativeNavigationController } from '../../src/runtime/shared/native-navigation'
import type { NativeNavigationPluginLike } from '../../src/runtime/shared/native'
import { normalizeTabs } from '../../src/runtime/shared/tabs'

// Both tabs need a user, so signed out there is no tab bar.
const { tabs } = normalizeTabs([
  { id: 'home', to: '/', label: 'Home', icon: 'i', sfSymbol: 'house', sfSymbolActive: 'house.fill', requiresAuth: true },
  { id: 'bills', to: '/bills', label: 'Bills', icon: 'i', sfSymbol: 'list.bullet', requiresAuth: true },
])

const chrome = (overrides: Partial<ChromeInput> = {}) => resolveChrome({
  platform: 'ios', nativeChrome: 'ios', nativeNavigation: true, tabs, path: '/', authenticated: true,
  overlays: 0, suppressed: 0, appName: 'App', ...overrides,
})

function mockPlugin(options: { transitions?: boolean } = {}) {
  const calls: [string, unknown][] = []
  const listeners: Record<string, (event: { id: string }) => void> = {}
  const plugin: NativeNavigationPluginLike = {
    configure: vi.fn(async (options) => {
      calls.push(['configure', options])
    }),
    setNavbar: vi.fn(async (options) => {
      calls.push(['setNavbar', options])
    }),
    setTabbar: vi.fn(async (options) => {
      calls.push(['setTabbar', options])
    }),
    addListener: vi.fn(async (event: string, listener: (event: { id: string }) => void) => {
      listeners[event] = listener
      return { remove: vi.fn(async () => {}) }
    }) as NativeNavigationPluginLike['addListener'],
  }
  if (options.transitions) {
    plugin.beginTransition = vi.fn(async (options) => {
      calls.push(['beginTransition', options])
      return { id: 't1' }
    })
    plugin.finishTransition = vi.fn(async (options) => {
      calls.push(['finishTransition', options])
    })
  }
  return { plugin, calls, listeners }
}

const colors = { foreground: '#0F172A' }

describe('native navigation controller', () => {
  it('configures CSS insets and routes native taps through onSelectTab', async () => {
    const { plugin, calls, listeners } = mockPlugin()
    const onSelectTab = vi.fn()
    const onBack = vi.fn()
    const controller = createNativeNavigationController({ plugin, onSelectTab, onBack, label: tab => tab.label.toUpperCase() })
    await controller.start()
    expect(calls[0]).toEqual(['configure', { contentInsetMode: 'css' }])

    await controller.apply(chrome(), colors)
    listeners.tabSelect!({ id: 'bills' })
    listeners.tabSelect!({ id: 'unknown' })
    listeners.navbarBack!({ id: '' })
    expect(onSelectTab).toHaveBeenCalledTimes(1)
    expect(onSelectTab.mock.calls[0]![0].id).toBe('bills')
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('sets the navbar, then shows the tab bar with the selected tab and SF Symbols', async () => {
    const { plugin, calls } = mockPlugin()
    const controller = createNativeNavigationController({ plugin, onSelectTab: vi.fn(), onBack: vi.fn() })
    await controller.apply(chrome(), colors)
    expect(calls).toEqual([
      ['setNavbar', { hidden: false, title: 'Home', large: true, backButton: { visible: false }, colors, leftItems: [], rightItems: [] }],
      ['setTabbar', {
        hidden: false,
        selectedId: 'home',
        tabs: [
          { id: 'home', title: 'Home', icon: { ios: { sfSymbol: 'house' } }, selectedIcon: { ios: { sfSymbol: 'house.fill' } } },
          { id: 'bills', title: 'Bills', icon: { ios: { sfSymbol: 'list.bullet' } } },
        ],
      }],
    ])
  })

  it('skips calls for bars that did not change', async () => {
    const { plugin, calls } = mockPlugin()
    const controller = createNativeNavigationController({ plugin, onSelectTab: vi.fn(), onBack: vi.fn() })
    await controller.apply(chrome(), colors)
    await controller.apply(chrome(), colors)
    expect(calls).toHaveLength(2)
    await controller.apply(chrome({ path: '/bills' }), colors)
    expect(calls.slice(2).map(([name]) => name)).toEqual(['setNavbar', 'setTabbar'])
  })

  it('hides the tab bar first while an overlay is open, and brings it back after', async () => {
    const { plugin, calls } = mockPlugin()
    const controller = createNativeNavigationController({ plugin, onSelectTab: vi.fn(), onBack: vi.fn() })
    await controller.apply(chrome(), colors)
    calls.length = 0
    await controller.apply(chrome({ overlays: 1 }), colors)
    // A soft hide: the same tabs and selection, animated, so iOS keeps the tab controller.
    expect(calls).toEqual([['setTabbar', expect.objectContaining({ hidden: true, animated: true, selectedId: 'home' })]])
    expect((calls[0]![1] as { tabs: unknown[] }).tabs).toHaveLength(2)
    calls.length = 0
    await controller.apply(chrome(), colors)
    expect(calls).toEqual([['setTabbar', expect.objectContaining({ hidden: false, animated: true, selectedId: 'home' })]])
  })

  it('sends the tab bar again when a native tap does not change the route', async () => {
    const { plugin, calls, listeners } = mockPlugin()
    let release!: () => void
    const navigated = new Promise<void>(resolve => (release = resolve))
    const controller = createNativeNavigationController({ plugin, onSelectTab: () => navigated, onBack: vi.fn() })
    await controller.start()
    await controller.apply(chrome(), colors)
    calls.length = 0
    // A guard keeps the app on home: the chrome state stays the same, but the native bar selected bills.
    listeners.tabSelect!({ id: 'bills' })
    release()
    await vi.waitFor(() => expect(calls).toEqual([['setTabbar', expect.objectContaining({ hidden: false, selectedId: 'home' })]]))
  })

  it('hides signed-in tabs signed out and follows the colour mode', async () => {
    const { plugin, calls } = mockPlugin()
    const controller = createNativeNavigationController({ plugin, onSelectTab: vi.fn(), onBack: vi.fn() })
    await controller.apply(chrome({ authenticated: false, path: '/login' }), colors)
    expect(calls).toEqual([
      ['setTabbar', { hidden: true }],
      ['setNavbar', { hidden: false, title: 'App', large: false, backButton: { visible: false }, colors, leftItems: [], rightItems: [] }],
    ])
    calls.length = 0
    await controller.apply(chrome({ authenticated: false, path: '/login' }), { foreground: '#FFFFFF' })
    expect(calls).toEqual([['setNavbar', expect.objectContaining({ colors: { foreground: '#FFFFFF' } })]])
  })

  it('retries a bar whose update failed', async () => {
    const { plugin, calls } = mockPlugin()
    vi.mocked(plugin.setNavbar).mockRejectedValueOnce(new Error('busy'))
    const controller = createNativeNavigationController({ plugin, onSelectTab: vi.fn(), onBack: vi.fn() })
    await expect(controller.apply(chrome(), colors)).rejects.toThrow('busy')
    await controller.apply(chrome(), colors)
    expect(calls.map(([name]) => name)).toEqual(['setNavbar', 'setTabbar'])
  })

  describe('tab switches', () => {
    // Starts on home with the bars shown, then lets each test tap a tab.
    async function started(onSelectTab: (tab: { id: string }) => unknown, options: { transitions?: boolean } = { transitions: true }) {
      const mock = mockPlugin(options)
      const controller = createNativeNavigationController({ plugin: mock.plugin, onSelectTab: tab => onSelectTab(tab) as Promise<void>, onBack: vi.fn() })
      await controller.start()
      await controller.apply(chrome(), colors)
      mock.calls.length = 0
      return { ...mock, controller }
    }

    it('crossfades: snapshot first, then the route and bars, then the fade', async () => {
      const app: { controller?: Awaited<ReturnType<typeof started>>['controller'] } = {}
      const ctx = await started(async () => {
        // The route changes while the snapshot covers the WebView.
        await app.controller!.apply(chrome({ path: '/bills' }), colors)
      })
      app.controller = ctx.controller
      ctx.listeners.tabSelect!({ id: 'bills' })
      await vi.waitFor(() => expect(ctx.calls.at(-1)?.[0]).toBe('finishTransition'))
      expect(ctx.calls.map(([name]) => name)).toEqual(['beginTransition', 'setNavbar', 'finishTransition'])
      expect(ctx.calls[0]![1]).toEqual({ direction: 'tab', duration: 180 })
      expect(ctx.calls.at(-1)![1]).toEqual({ id: 't1', direction: 'tab', duration: 180 })
    })

    it('does not send the tab bar again for the tab the user tapped', async () => {
      const app: { controller?: Awaited<ReturnType<typeof started>>['controller'] } = {}
      const ctx = await started(() => app.controller!.apply(chrome({ path: '/bills' }), colors))
      app.controller = ctx.controller
      ctx.listeners.tabSelect!({ id: 'bills' })
      await vi.waitFor(() => expect(ctx.calls.at(-1)?.[0]).toBe('finishTransition'))
      expect(ctx.calls.some(([name]) => name === 'setTabbar')).toBe(false)
      // A later change of selection that was not a tap is sent.
      await ctx.controller.apply(chrome(), colors)
      expect(ctx.calls.at(-1)).toEqual(['setTabbar', expect.objectContaining({ selectedId: 'home' })])
    })

    it('selects the tapped tab again when a tab bar update with the old selection ran after the tap', async () => {
      const app: { controller?: Awaited<ReturnType<typeof started>>['controller'] } = {}
      let release!: () => void
      const navigated = new Promise<void>(resolve => (release = resolve))
      const relabelled = normalizeTabs(tabs.map(tab => ({ ...tab, label: `${tab.label}!` }))).tabs
      const ctx = await started(async () => {
        await navigated
        await app.controller!.apply(chrome({ tabs: relabelled, path: '/bills' }), colors)
      })
      app.controller = ctx.controller
      ctx.listeners.tabSelect!({ id: 'bills' })
      // The labels change (i18n ready) before the route does: the bar is sent with home selected.
      await ctx.controller.apply(chrome({ tabs: relabelled }), colors)
      expect(ctx.calls.at(-1)).toEqual(['setTabbar', expect.objectContaining({ selectedId: 'home' })])
      release()
      await vi.waitFor(() => expect(ctx.calls.at(-1)?.[0]).toBe('finishTransition'))
      expect(ctx.calls.filter(([name]) => name === 'setTabbar').at(-1)).toEqual(['setTabbar', expect.objectContaining({ selectedId: 'bills' })])
    })

    it('selects the tapped tab again when the tap came while a tab bar update ran', async () => {
      const app: { controller?: Awaited<ReturnType<typeof started>>['controller'] } = {}
      const ctx = await started(() => app.controller!.apply(chrome({ path: '/bills' }), colors))
      app.controller = ctx.controller
      await ctx.controller.apply(chrome({ overlays: 1 }), colors)
      let land!: () => void
      vi.mocked(ctx.plugin.setTabbar).mockImplementationOnce(async (options) => {
        ctx.calls.push(['setTabbar', options])
        await new Promise<void>(resolve => (land = resolve))
      })
      // An overlay closes: the bar comes back with home selected, and the user taps bills before that call lands.
      const update = ctx.controller.apply(chrome(), colors)
      await vi.waitFor(() => expect(ctx.calls.filter(([name]) => name === 'setTabbar')).toHaveLength(2))
      ctx.listeners.tabSelect!({ id: 'bills' })
      land()
      await update
      await vi.waitFor(() => expect(ctx.calls.at(-1)?.[0]).toBe('finishTransition'))
      expect(ctx.calls.filter(([name]) => name === 'setTabbar').at(-1)).toEqual(['setTabbar', expect.objectContaining({ selectedId: 'bills' })])
    })

    it('removes the snapshot and resyncs the tab bar when the navigation fails', async () => {
      const ctx = await started(() => Promise.reject(new Error('guard')))
      ctx.listeners.tabSelect!({ id: 'bills' })
      await vi.waitFor(() => expect(ctx.calls.at(-1)?.[0]).toBe('finishTransition'))
      expect(ctx.calls.map(([name]) => name)).toEqual(['beginTransition', 'setTabbar', 'finishTransition'])
      expect(ctx.calls[1]![1]).toEqual(expect.objectContaining({ selectedId: 'home' }))
    })

    it('runs quick taps one at a time, and only the last waiting one', async () => {
      const app: { controller?: Awaited<ReturnType<typeof started>>['controller'] } = {}
      const visited: string[] = []
      const ctx = await started(async (tab) => {
        visited.push(tab.id)
        await new Promise(resolve => setTimeout(resolve, 5))
        await app.controller!.apply(chrome({ path: tab.id === 'home' ? '/' : '/bills' }), colors)
      })
      app.controller = ctx.controller
      ctx.listeners.tabSelect!({ id: 'bills' })
      ctx.listeners.tabSelect!({ id: 'home' })
      ctx.listeners.tabSelect!({ id: 'bills' })
      ctx.listeners.tabSelect!({ id: 'home' })
      await vi.waitFor(() => expect(visited).toEqual(['bills', 'home']))
      await vi.waitFor(() => expect(ctx.calls.filter(([name]) => name === 'finishTransition')).toHaveLength(2))
      // Every transition finishes before the next one begins.
      const transitions = ctx.calls.map(([name]) => name).filter(name => name.endsWith('Transition'))
      expect(transitions).toEqual(['beginTransition', 'finishTransition', 'beginTransition', 'finishTransition'])
    })

    it('skips the crossfade for the selected tab, and without plugin support', async () => {
      const onSelectTab = vi.fn(async () => {})
      const same = await started(onSelectTab)
      same.listeners.tabSelect!({ id: 'home' })
      await vi.waitFor(() => expect(onSelectTab).toHaveBeenCalledTimes(1))
      await same.controller.idle()
      expect(same.calls).toEqual([])

      const old = await started(onSelectTab, { transitions: false })
      old.listeners.tabSelect!({ id: 'bills' })
      await vi.waitFor(() => expect(onSelectTab).toHaveBeenCalledTimes(2))
      await vi.waitFor(() => expect(old.calls.map(([name]) => name)).toEqual(['setTabbar']))
    })

    it('switches without a crossfade when the duration is 0', async () => {
      const { plugin, calls, listeners } = mockPlugin({ transitions: true })
      const onSelectTab = vi.fn(async () => {})
      const controller = createNativeNavigationController({ plugin, onSelectTab, onBack: vi.fn(), tabTransitionDuration: 0 })
      await controller.start()
      await controller.apply(chrome(), colors)
      listeners.tabSelect!({ id: 'bills' })
      await vi.waitFor(() => expect(onSelectTab).toHaveBeenCalled())
      await controller.idle()
      expect(calls.some(([name]) => name === 'beginTransition')).toBe(false)
    })
  })

  describe('navbar actions', () => {
    const settings = { id: 'settings', label: 'Settings', sfSymbol: 'gearshape', to: '/settings' }

    it('sends the actions as navbar items: icons when they have one, else text', async () => {
      const { plugin, calls } = mockPlugin()
      const controller = createNativeNavigationController({ plugin, onSelectTab: vi.fn(), onBack: vi.fn() })
      await controller.apply(chrome({ page: { actions: [settings, { id: 'edit', label: 'Edit', disabled: true }] } }), colors)
      expect(calls[0]).toEqual(['setNavbar', expect.objectContaining({
        leftItems: [],
        rightItems: [
          { id: 'settings', accessibilityLabel: 'Settings', icon: { ios: { sfSymbol: 'gearshape' } } },
          { id: 'edit', accessibilityLabel: 'Edit', title: 'Edit', enabled: false },
        ],
      })])
    })

    it('keeps left items beside the back button', async () => {
      const { plugin, calls } = mockPlugin()
      const controller = createNativeNavigationController({ plugin, onSelectTab: vi.fn(), onBack: vi.fn() })
      await controller.apply(chrome({ path: '/bills/3', page: { actions: [{ ...settings, placement: 'left', androidIcon: 'ic_settings' }] } }), colors)
      expect(calls[0]).toEqual(['setNavbar', expect.objectContaining({
        backButton: { visible: true, supplements: true },
        leftItems: [{ id: 'settings', accessibilityLabel: 'Settings', icon: { ios: { sfSymbol: 'gearshape' }, android: { resource: 'ic_settings' } } }],
        rightItems: [],
      })])
    })

    it('sets the navbar again when the actions change, and clears them on a page without any', async () => {
      const { plugin, calls } = mockPlugin()
      const controller = createNativeNavigationController({ plugin, onSelectTab: vi.fn(), onBack: vi.fn() })
      await controller.apply(chrome({ page: { actions: [settings] } }), colors)
      await controller.apply(chrome({ page: { actions: [settings] } }), colors)
      await controller.apply(chrome({ page: { actions: [{ ...settings, disabled: true }] } }), colors)
      await controller.apply(chrome({ path: '/bills' }), colors)
      const navbars = calls.filter(([name]) => name === 'setNavbar').map(([, options]) => (options as { rightItems: unknown[] }).rightItems)
      expect(navbars).toEqual([
        [{ id: 'settings', accessibilityLabel: 'Settings', icon: { ios: { sfSymbol: 'gearshape' } } }],
        [{ id: 'settings', accessibilityLabel: 'Settings', icon: { ios: { sfSymbol: 'gearshape' } }, enabled: false }],
        [],
      ])
    })

    it('routes a navbar item tap to the current page action, ignoring unknown and disabled ones', async () => {
      const { plugin, listeners } = mockPlugin()
      const onAction = vi.fn()
      const controller = createNativeNavigationController({ plugin, onSelectTab: vi.fn(), onBack: vi.fn(), onAction })
      await controller.start()
      await controller.apply(chrome({ page: { actions: [settings, { id: 'edit', label: 'Edit', disabled: true }] } }), colors)
      listeners.navbarItemTap!({ id: 'settings' })
      listeners.navbarItemTap!({ id: 'edit' })
      listeners.navbarItemTap!({ id: 'unknown' })
      await vi.waitFor(() => expect(onAction).toHaveBeenCalledTimes(1))
      expect(onAction.mock.calls[0]![0]).toMatchObject({ id: 'settings', to: '/settings' })

      // On another page the gear is gone, so a late tap does nothing.
      await controller.apply(chrome({ path: '/bills' }), colors)
      listeners.navbarItemTap!({ id: 'settings' })
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(onAction).toHaveBeenCalledTimes(1)
    })

    it('logs a failing action instead of rejecting', async () => {
      const { plugin, listeners } = mockPlugin()
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const controller = createNativeNavigationController({
        plugin, onSelectTab: vi.fn(), onBack: vi.fn(), onAction: () => {
          throw new Error('boom')
        },
      })
      await controller.start()
      await controller.apply(chrome({ page: { actions: [settings] } }), colors)
      listeners.navbarItemTap!({ id: 'settings' })
      await vi.waitFor(() => expect(error).toHaveBeenCalled())
      error.mockRestore()
    })
  })
})
