/**
 * A tab of the app's tab bar. The same entry feeds the native tab bar (iOS, `@capgo/capacitor-native-navigation`), the
 * web tab bar (`MobileTabBar`) and the page titles (`MobileHeader` / native navbar).
 */
export interface MobileTabDefinition {
  /** Stable id: the native tab id, the `:key` and what `extendMobileTabs` replaces by. */
  id: string
  /** The tab's root page, e.g. `/bills`. */
  to: string
  /** Label under the icon. */
  label: string
  /** i18n key of the label (used when `@nuxtjs/i18n` has it). */
  labelKey?: string
  /** Navbar title on this tab. Default: the label. */
  title?: string
  titleKey?: string
  /** Nuxt UI icon of the web tab bar, e.g. `i-lucide-receipt-text`. */
  icon: string
  /** Icon of the selected tab in the web tab bar. Default: `icon`. */
  activeIcon?: string
  /** SF Symbol of the native iOS tab, e.g. `list.bullet.rectangle`. */
  sfSymbol?: string
  /** SF Symbol of the selected native tab, e.g. `list.bullet.rectangle.fill`. */
  sfSymbolActive?: string
  /** Android drawable resource name of the native tab (with `nativeChrome: 'all'`). */
  androidIcon?: string
  /** Hidden while signed out (with `mobile.auth`). Default `false`: which pages need a user is up to the app's route rules. */
  requiresAuth?: boolean
  /**
   * Paths on which this tab is the selected one. Default: `to` and everything below it (`/bills/**`); `/` only matches
   * itself. A pattern ending in `/**` matches the path and everything below it.
   */
  match?: string | string[]
  /** iOS large title on the tab's root page. Default `true`. */
  largeTitle?: boolean
  /** Lower first; tabs without `order` follow in registration order. */
  order?: number
  /** `false` leaves the tab out, e.g. a module's tab the app does not want: `{ id: 'shifts', enabled: false }`. */
  enabled?: boolean
}

/**
 * Fields of a tab a module adds, set by the app in `mobile.tabs`: the ones the module leaves out, such as its place
 * (`{ id: 'crew', order: 1 }`) or whether it shows (`{ id: 'shifts', enabled: false }`). The module's own fields follow
 * the app's and replace them.
 */
export type MobileTabOverride = Partial<MobileTabDefinition> & { id: string }

/** A tab after normalization: `match` resolved, `requiresAuth` decided. */
export interface MobileTab extends Omit<MobileTabDefinition, 'match' | 'requiresAuth' | 'enabled'> {
  match: string[]
  requiresAuth: boolean
}

/**
 * A button in the navbar: the native one on iOS (and Android with `nativeChrome: 'all'`), `MobileHeader` elsewhere. Set
 * with `definePageMeta({ mobile: { actions } })` or `useMobileNavbarActions()`; it shows on that page only.
 */
export interface MobileNavbarAction {
  /** Stable id: what a native tap reports and the `:key` in `MobileHeader`. */
  id: string
  /** Accessible name; shown as text when the platform has no icon for it. */
  label: string
  /** i18n key of the label (used when `@nuxtjs/i18n` has it). */
  labelKey?: string
  /** Nuxt UI icon in `MobileHeader`, e.g. `i-lucide-settings`. */
  icon?: string
  /** SF Symbol of the native iOS button, e.g. `gearshape`. */
  sfSymbol?: string
  /** Android drawable resource name of the native button (with `nativeChrome: 'all'`). */
  androidIcon?: string
  /** Side of the navbar. Default `right`. */
  placement?: 'left' | 'right'
  /** Greyed out and not tappable. */
  disabled?: boolean
  /** Called on a tap. */
  onSelect?: () => unknown
  /** Navigated to on a tap (after `onSelect`, when both are set). */
  to?: string
}

/** `definePageMeta({ mobile: { ... } })`. */
export interface MobilePageMeta {
  /** Navbar / header title of this page. Default: the selected tab's title, else `appName`. */
  title?: string
  titleKey?: string
  /** iOS large title. Default: on a tab's root page. */
  largeTitle?: boolean
  /** `false` hides the tab bar on this page, `true` shows it even when no tab matches. */
  tabBar?: boolean
  /** `false` hides the navbar / header on this page. */
  navbar?: boolean
  /** The id of the tab to select on this page, when its path does not match one. */
  tab?: string
  /** A back button in the navbar / header. Default: on pages that are not a tab's root page. */
  back?: boolean
  /** Navbar buttons on this page, e.g. a settings gear. Reactive ones: `useMobileNavbarActions()`. */
  actions?: MobileNavbarAction[]
  /**
   * Native pull to refresh on this page (with the native chrome). `false` turns it off here. Default: the app's
   * `pullToRefresh` option.
   */
  pullToRefresh?: boolean
}

export type NativeChromeOption = 'ios' | 'all' | false

/** `mobile.splashScreen` as an object. */
export interface SplashScreenOptions {
  /**
   * The component shown, by name. Default `MobileSplashScreen`: the app's own (`app/components/Mobile/SplashScreen.vue`)
   * when it has one, else the module's.
   */
  component?: string
  /** Logo of the default splash screen, a public path or URL. Default: the app name's first letter in a tile. */
  logo?: string
  /** Background of the default splash screen. Default: the `theme-color` values, `#ffffff` and `#0a0a0a`. */
  background?: { light?: string, dark?: string }
  /** Milliseconds the splash screen stays up at least, so a fast start does not flash it. Default `400`. */
  minDuration?: number
  /** Milliseconds after which it hides even when the app still holds it. Default `10000`; `0` for no limit. */
  maxDuration?: number
  /**
   * Keep Capacitor's native launch screen (`@capacitor/splash-screen`) up until the splash screen has painted, then
   * hide it at once. Default `true` (when the plugin is installed); `false` leaves it to the app's Capacitor config.
   */
  native?: boolean
}

export interface ModuleOptions {
  /**
   * Reverse-DNS app id, e.g. `nu.frigear.app`. Becomes `capacitor.config.appId` and, lowercased, the URL scheme of the
   * OAuth redirect. Default: `capacitor.config.appId`.
   */
  appId?: string
  /** Display name: `capacitor.config.appName` and the fallback page title. */
  appName?: string
  /**
   * The tabs. Modules add theirs with `extendMobileTabs()` from `@frigear-nu/mobile/utils`; an entry here with the id
   * of a module's tab sets the fields the module leaves out (`{ id: 'crew', order: 1 }`), or leaves the tab out
   * (`{ id: 'shifts', enabled: false }`).
   */
  tabs?: (MobileTabDefinition | MobileTabOverride)[]
  /**
   * Whether the shell follows the sign-in state of `@frigear-nu/auth` in client mode (tabs with `requiresAuth` only
   * show signed in). Default: on when Auth runs in client mode.
   */
  auth?: boolean
  /** `true` (default): a static SPA (`ssr: false`), which is what Capacitor serves from the device. */
  spa?: boolean
  /** Name of the layout pages get: the module's `mobile` layout unless the app has one of that name. Default `mobile`; `false` for none. */
  layout?: string | false
  /**
   * Native navbar and tab bar (`@capgo/capacitor-native-navigation`) instead of the web ones: `ios` (default) on iPhone,
   * `all` on iPhone and Android, `false` never. Without the plugin installed the web chrome is used.
   */
  nativeChrome?: NativeChromeOption
  /**
   * Tab switches keep each tab's own page as it was left (mounted, scrolled), like a native tab bar. Pages below a tab
   * still remount. A page opts out with `definePageMeta({ keepalive: false })`. Default `true`.
   */
  keepTabsAlive?: boolean
  /** Length of the crossfade between tabs with the native tab bar, in ms. `0` switches without one. Default `180`. */
  tabTransitionDuration?: number
  /**
   * Length of the native push / pop when a page of a tab opens or closes with the native chrome, in ms: the old page
   * stays on screen until the new one has rendered, then slides away. `0` switches without one. Default `300`.
   */
  pageTransitionDuration?: number
  /**
   * Native pull to refresh on every page (with the native chrome): it refreshes the page's `useAsyncData` /
   * `useFetch` data and runs `onMobileRefresh()` handlers and the `mobile:refresh` hook. A page opts out with
   * `definePageMeta({ mobile: { pullToRefresh: false } })`. Default `true`.
   */
  pullToRefresh?: boolean
  native?: {
    /** Status bar text follows the app's colour mode. Default `true`. */
    statusBar?: boolean
    /** iOS: the bar with Done above the keyboard (number pads have none otherwise). Default `true`. */
    keyboardAccessoryBar?: boolean
    /** A selection tick when a switch (`role="switch"`) is tapped. Default `true`. */
    switchHaptics?: boolean
    /** Android back button: close an overlay, go back, then minimize the app. Default `true`. */
    backButton?: boolean
  }
  appearance?: {
    /** The iOS type scale (17pt body) instead of the web one a step smaller. Default `true`. */
    iosTypeScale?: boolean
    /** No grey flash over tapped elements, and `:active` states on iOS. Default `true`. */
    tapHighlight?: boolean
    /** Toasts at the top, below the navbar, as iOS banners. Default `true`. */
    toasterOffset?: boolean
  }
  /**
   * A splash screen over the app until its first page has rendered (and whatever the app holds it for, with
   * `useMobileSplash()`). Off by default. `true`: `MobileSplashScreen`; a string: a component by name; an object: options.
   */
  splashScreen?: boolean | string | SplashScreenOptions
  /** Deep links routed into the app (OAuth callbacks are always left to `@frigear-nu/auth`). */
  deepLinks?: {
    /** `https` hosts of universal links / app links, e.g. `['app.example.com']`. Default none. */
    hosts?: string[]
    /** Custom schemes. Default: the app id, lowercased. `false` turns deep links off. */
    schemes?: string[] | false
  }
  dev?: {
    /**
     * A build to run on a phone against a server on this machine (no live reload): `localhost` in the OAuth issuer
     * and API base is rewritten to this machine's LAN address. Only applies when `MOBILE_LAN` is set
     * (`MOBILE_LAN=1`, or `MOBILE_LAN=192.168.1.20`), never in `nuxt dev` (live reload rewrites on its own) or with
     * `MOBILE_RELEASE=1`. `true` (default) detects the address, a string fixes it.
     */
    lanHost?: boolean | string
  }
  ios?: {
    /** `NSAllowsLocalNetworking` in Info.plist (plain http to the LAN, for development servers). Default `true`. */
    allowLocalNetworking?: boolean
  }
  /** Warnings on dev / build start about the native projects and missing plugins. Default `true`. */
  doctor?: boolean
  /**
   * A website that has the pages the app does not: navigation to a path with no page in the app, and taps on links to
   * that website or to other sites, open in the in-app browser (`@capacitor/browser`; a new tab in a browser). `true`:
   * the issuer of `@frigear-nu/auth` in client mode, whose session the in-app browser shares; a string: the website's
   * URL. Off by default.
   */
  host?: boolean | string | MobileHostOptions
  /**
   * On a device, the responses of `useCachedFetch` / `useCachedAsyncData` (`@frigear-nu/ui`) are also kept in the app's
   * Cache directory (`@capacitor/filesystem`, one file per key, per signed-in user), so the pages show them at once
   * after a cold start and refresh in the background. Default `true` (when the plugin and `@frigear-nu/ui` are
   * installed); `false` keeps the cache in memory only. In a browser it does nothing.
   */
  persistentCache?: boolean | MobilePersistentCacheOptions
  /**
   * Reading NFC tags with `useNfc()` (`@capgo/capacitor-nfc`, a dependency of the app). `frigear-mobile native` adds
   * what the native projects need: on iOS `NFCReaderUsageDescription` in Info.plist and the
   * `com.apple.developer.nfc.readersession.formats` entitlement (`TAG`, in `App/App.entitlements`), on Android the `NFC`
   * permission and the optional `android.hardware.nfc` feature; `doctor` checks them. Off by default; `true` or the
   * options.
   */
  nfc?: boolean | MobileNfcOptions
}

export interface MobileNfcOptions {
  /** iOS: why the app reads NFC tags (`NFCReaderUsageDescription`). Default: "Reads NFC tags you hold to the phone." */
  usageDescription?: string
}

export interface MobilePersistentCacheOptions {
  /** How old (ms) a stored response may be and still show at startup. Default seven days. */
  maxAge?: number
  /** How long (ms) the start of the app waits for the stored responses at most. Default `500`. */
  timeout?: number
}

export interface MobileHostOptions {
  /** The website's URL. Default: the issuer of `@frigear-nu/auth` in client mode. */
  url?: string
  /** Navigation to a path the app has no page for opens that path on the website. Default `true`. */
  routes?: boolean
  /** Taps on links to the website or to other sites open in the in-app browser. Default `true`. */
  links?: boolean
}

/** `runtimeConfig.public.mobile`. */
export interface MobilePublicConfig {
  appId: string
  appName: string
  auth: boolean
  nativeChrome: NativeChromeOption
  layout: string | false
  keepTabsAlive: boolean
  tabTransitionDuration: number
  pageTransitionDuration: number
  pullToRefresh: boolean
  toasterOffset: boolean
  native: { statusBar: boolean, keyboardAccessoryBar: boolean, switchHaptics: boolean, backButton: boolean }
  deepLinks: { hosts: string[], schemes: string[] }
  splashScreen: MobileSplashConfig
  /** Set on `MOBILE_LAN` builds only. */
  lanHost: string
  /** `mobile.host`: `url` is empty for the issuer of Auth in client mode. */
  host: { enabled: boolean, url: string, routes: boolean, links: boolean }
  /** `mobile.persistentCache`. */
  persistentCache: { enabled: boolean, maxAge: number, timeout: number }
}

/** `runtimeConfig.public.mobile.splashScreen`: the timing can be changed per environment. */
export interface MobileSplashConfig {
  enabled: boolean
  logo: string
  background: { light: string, dark: string }
  minDuration: number
  maxDuration: number
  native: boolean
}

/** What the module writes to `.nuxt/mobile/native.json` for the `frigear-mobile` CLI. */
export interface MobileNativeManifest {
  appId: string
  appName: string
  /** The OAuth redirect URI on a device, when the app signs in. */
  redirectUri: string
  /** URL schemes the iOS and Android projects must register (the redirect URI's and `deepLinks.schemes`). */
  schemes: string[]
  /** `https` hosts of app links. */
  hosts: string[]
  allowLocalNetworking: boolean
  /** Capacitor plugins the enabled features use, required ones first. */
  plugins: { name: string, required: boolean, feature: string }[]
  /** `mobile.nfc`: the native projects need the NFC usage description, entitlement and permission. */
  nfc?: { usageDescription: string } | null
}

export interface MobileDeepLinkContext {
  url: string
  /** The app path the link resolved to. Change it to route elsewhere. */
  path: string
  /** Call to handle the link yourself (no navigation). */
  preventDefault: () => void
}

export interface MobileBackButtonContext {
  canGoBack: boolean
  /** Call when the hook handled the press. */
  preventDefault: () => void
}
