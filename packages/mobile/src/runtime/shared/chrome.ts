import type { MobileNavbarAction, MobilePageMeta, MobileTab, NativeChromeOption } from '../../types'
import { wantsPullToRefresh } from './pull-to-refresh'
import { findActiveTab, isTabRoot } from './tabs'

/** Overlays Nuxt UI renders open: modals, slideovers, drawers (dropdown menus and popovers are not dialogs). */
export const OPEN_OVERLAY_SELECTOR = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'

export type MobilePlatform = 'ios' | 'android' | 'web'

export interface ChromeInput {
  platform: MobilePlatform
  nativeChrome: NativeChromeOption
  /** Whether `@capgo/capacitor-native-navigation` is installed. */
  nativeNavigation: boolean
  /** iOS on an iPhone, not on an iPad or a Mac. Default `true`. */
  iphone?: boolean
  tabs: MobileTab[]
  path: string
  page?: MobilePageMeta
  /** Navbar actions the page set with `useMobileNavbarActions()`, after `page.actions`. */
  actions?: MobileNavbarAction[]
  /** `null` when the app has no sign-in. */
  authenticated: boolean | null
  /** Open dialogs, slideovers, drawers. */
  overlays: number
  /** Open `suppress()` calls. */
  suppressed: number
  /** The splash screen is up: no navbar or tab bar (the native ones draw above the WebView). */
  splash?: boolean
  appName: string
  /** The app's `pullToRefresh` option: pull to refresh on every page. */
  pullToRefresh?: boolean
  /** Translates an i18n key, returning `fallback` when there is none. */
  translate?: (key: string | undefined, fallback: string) => string
}

/** A navbar action as shown: label translated, side decided. */
export interface ChromeAction extends MobileNavbarAction {
  placement: 'left' | 'right'
}

export interface ChromeState {
  /** `native`: the plugin draws the navbar and tab bar; `web`: `MobileHeader` / `MobileTabBar` do. */
  mode: 'native' | 'web'
  /** The tabs shown (signed out, `requiresAuth` tabs are left out). */
  tabs: MobileTab[]
  activeTab: MobileTab | null
  tabBar: { visible: boolean }
  /** The tabs as a sidebar, in place of the web tab bar in a wide window. It stays while an overlay is open. */
  sidebar: { visible: boolean }
  header: { visible: boolean, title: string, largeTitle: boolean, back: boolean, actions: ChromeAction[] }
  /** Native pull to refresh on this page: not while an overlay or the splash screen is up. */
  pullToRefresh: boolean
}

/**
 * Whether the native bars draw the chrome on this platform. Never on an iPad or a Mac: iPadOS puts the native tabs at
 * the top, under the plugin's navbar, which takes every tap on them.
 */
export function usesNativeChrome(platform: MobilePlatform, option: NativeChromeOption, pluginInstalled: boolean, iphone = true): boolean {
  if (!pluginInstalled || option === false || platform === 'web') return false
  if (platform === 'ios' && !iphone) return false
  return option === 'all' || platform === 'ios'
}

/**
 * The page's navbar actions: `definePageMeta` ones, then `useMobileNavbarActions()` ones. A later action with the same
 * id replaces an earlier one in its place.
 */
export function resolveNavbarActions(
  actions: (MobileNavbarAction[] | undefined)[],
  translate: (key: string | undefined, fallback: string) => string = (_key, fallback) => fallback,
): ChromeAction[] {
  const byId = new Map<string, ChromeAction>()
  for (const action of actions.flat()) {
    if (!action?.id) continue
    byId.set(action.id, { ...action, label: translate(action.labelKey, action.label), placement: action.placement ?? 'right' })
  }
  return [...byId.values()]
}

/**
 * Everything the shell shows for a route: which chrome (native or web), the tabs, the selected one, whether the tab
 * bar shows (not while an overlay is open: on iOS 26 it floats over the WebView and would cover a sheet's actions) and
 * the title (page meta, else the selected tab, else the app name) and the navbar actions of the page.
 */
export function resolveChrome(input: ChromeInput): ChromeState {
  const translate = input.translate ?? ((_key: string | undefined, fallback: string) => fallback)
  const page = input.page ?? {}
  const tabs = input.tabs.filter(tab => !tab.requiresAuth || input.authenticated !== false)
  const activeTab = findActiveTab(tabs, input.path, page.tab) ?? null
  const root = isTabRoot(activeTab ?? undefined, input.path)

  const tabTitle = activeTab ? translate(activeTab.titleKey, activeTab.title ?? translate(activeTab.labelKey, activeTab.label)) : undefined
  const title = page.title || page.titleKey ? translate(page.titleKey, page.title ?? input.appName) : (tabTitle ?? input.appName)

  const mode = usesNativeChrome(input.platform, input.nativeChrome, input.nativeNavigation, input.iphone) ? 'native' : 'web'
  const hasTabs = (page.tabBar ?? !!activeTab) && tabs.length > 0 && !input.splash
  return {
    mode,
    tabs,
    activeTab,
    tabBar: { visible: hasTabs && input.overlays === 0 && input.suppressed === 0 },
    sidebar: { visible: mode === 'web' && hasTabs },
    header: {
      visible: page.navbar !== false && !input.splash,
      title,
      largeTitle: page.largeTitle ?? (root && (activeTab?.largeTitle ?? true)),
      back: page.back ?? (activeTab ? !root : tabs.length > 0),
      actions: resolveNavbarActions([page.actions, input.actions], translate),
    },
    pullToRefresh: wantsPullToRefresh(input.pullToRefresh, page.pullToRefresh) && input.overlays === 0 && !input.splash,
  }
}
