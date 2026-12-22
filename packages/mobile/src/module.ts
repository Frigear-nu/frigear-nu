import { existsSync, readFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import {
  addComponent,
  addImports,
  addPlugin,
  addTemplate,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
  useLogger,
} from '@nuxt/kit'
import type { ModuleDependencyMeta, Nuxt, NuxtPage } from '@nuxt/schema'
import {
  addOptionalImports,
  defineVirtualRegistry,
  inlineModuleRuntime,
  markClientOnlyApp,
  registerLocales,
  registerModule,
  registerTailwindSource,
} from '@frigear-nu/module-kit/utils'
import { defu } from 'defu'
import { resolveAuthMode } from '@frigear-nu/auth/mode'
import type {
  MobileBackButtonContext,
  MobileDeepLinkContext,
  MobileNativeManifest,
  MobilePageMeta,
  MobilePublicConfig,
  MobileTab,
  MobileTabDefinition,
  ModuleOptions,
} from './types'
import { appIdScheme, isPackageInstalled, nativeLoaderTemplate, resolveDeepLinks, resolveLanHost, resolveNfc, resolveSchemes, tabsTemplate, usedPlugins } from './build'
import { NATIVE_PLUGINS, type NativePluginName } from './runtime/shared/native'
import { findTabsWithoutPage, normalizeTabs } from './runtime/shared/tabs'
import { runDoctor } from './runtime/cli/doctor'
import { resolveSplashScreen } from './runtime/shared/splash'
import { resolveHostOption } from './runtime/shared/host'

export type * from './types'

declare module 'nuxt/schema' {
  interface NuxtConfig {
    mobile?: ModuleOptions
  }

  interface PublicRuntimeConfig {
    mobile: MobilePublicConfig
  }
}

declare module '#app' {
  interface PageMeta {
    /** Title, tab bar and navbar of this page in the mobile shell. */
    mobile?: MobilePageMeta
  }

  interface RuntimeNuxtHooks {
    /** A deep link opened the app (not an OAuth callback). Change `path`, or `preventDefault()` to handle it yourself. */
    'mobile:deep-link': (ctx: MobileDeepLinkContext) => void | Promise<void>
    /** The Android back button, before the module acts. `preventDefault()` when you handled it. */
    'mobile:back-button': (ctx: MobileBackButtonContext) => void | Promise<void>
    /** The user pulled to refresh. The spinner stays until every handler has resolved (10 s at most). */
    'mobile:refresh': () => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/mobile'
const FALLBACK_APP_ID = 'com.example.app'

type MobileOptionsInNuxt = ModuleOptions & { _tabs?: MobileTabDefinition[] }
const mobileOptionsOf = (nuxt: Nuxt): MobileOptionsInNuxt | undefined => {
  const value = (nuxt.options as { mobile?: MobileOptionsInNuxt | false }).mobile
  return value || undefined
}

// One LAN lookup per Nuxt instance: `moduleDependencies` and `setup` both need it.
const lanHosts = new WeakMap<Nuxt, string | undefined>()
function lanHostOf(nuxt: Nuxt): string | undefined {
  if (!lanHosts.has(nuxt)) {
    lanHosts.set(nuxt, resolveLanHost({
      dev: nuxt.options.dev,
      option: mobileOptionsOf(nuxt)?.dev?.lanHost ?? true,
      env: process.env,
      interfaces: networkInterfaces,
    }))
  }
  return lanHosts.get(nuxt)
}

const appIdOf = (nuxt: Nuxt): string | undefined => mobileOptionsOf(nuxt)?.appId
  ?? (nuxt.options as { capacitor?: { config?: { appId?: string } } }).capacitor?.config?.appId

export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'mobile', compatibility: { nuxt: '>=4.0.0' } },
  // No array defaults: Nuxt merges options with defu, which would append the app's tabs to them.
  defaults: {
    spa: true,
    layout: 'mobile',
    nativeChrome: 'ios',
    keepTabsAlive: true,
    tabTransitionDuration: 180,
    pageTransitionDuration: 300,
    pullToRefresh: true,
    native: { statusBar: true, keyboardAccessoryBar: true, switchHaptics: true, backButton: true },
    appearance: { iosTypeScale: true, tapHighlight: true, toasterOffset: true },
    dev: { lanHost: true },
    ios: { allowLocalNetworking: true },
    doctor: true,
  },
  moduleDependencies: (nuxt: Nuxt): Record<string, ModuleDependencyMeta> => {
    // A static app without a server of its own: modules installed after this one leave out their server parts
    // (`isClientOnlyApp`). Modules listed before it in `modules` see it from the list.
    markClientOnlyApp(nuxt)
    const appId: string = appIdOf(nuxt) ?? FALLBACK_APP_ID
    const appName: string = mobileOptionsOf(nuxt)?.appName
      ?? (nuxt.options as { capacitor?: { config?: { appName?: string } } }).capacitor?.config?.appName
      ?? appId
    const lanHost = lanHostOf(nuxt)
    // Auth when the app configures it. Never its mode: that is the app's own `authentication.mode` (a default would
    // arrive after Nuxt picked the dependencies), and setup checks it is `client`.
    const authConfigured = (nuxt.options as { authentication?: unknown }).authentication !== undefined
    // `nu.my_company.App` → `nu.my-company.app`: a URL scheme has no `_` and the OAuth client rejects one.
    const scheme = appIdScheme(appId)
    // The native launch screen stays up until the splash screen has painted (the splash plugin hides it).
    const { splash } = resolveSplashScreen(mobileOptionsOf(nuxt)?.splashScreen)
    return {
      '@frigear-nu/module-kit': { version: '>=0.0.1' },
      '@nuxt/ui': { version: '>=4.0.0' },
      // i18n loads a locale's messages from its server route `/_i18n/<hash>/<locale>/messages.json`, and the device has
      // no server: written into the static build, every locale loads (without it, only the prerendered default did).
      '@nuxtjs/i18n': {
        version: '>=10.0.0',
        optional: true,
        defaults: { experimental: { prerenderMessages: true } },
      },
      'nuxt-capacitor': {
        version: '>=0.3.3',
        defaults: {
          // On: every dev start would run `nuxt generate` and `cap sync`. Sync explicitly (`cap sync`).
          autoSync: false,
          config: {
            appId,
            appName,
            plugins: {
              // The WebView shrinks above the keyboard, so a sheet's dvh-based height keeps its actions in view.
              Keyboard: { resize: 'native', resizeOnFullScreen: true },
              ...(splash.native ? { SplashScreen: { launchAutoHide: false, launchFadeOutDuration: 0 } } : {}),
            },
          },
        },
      },
      ...(authConfigured
        ? {
            '@frigear-nu/auth': {
              version: '>=0.0.1',
              // Scalars only: array defaults would be appended to the app's own (defu). Read in Auth's setup.
              defaults: {
                client: {
                  // No server of its own: the `/api/` requests of the app's modules go to the API (`apiBase`).
                  routeApi: true,
                  ...(scheme ? { native: { scheme } } : {}),
                  ...(lanHost ? { dev: { rewriteLoopback: lanHost } } : {}),
                },
              },
            },
          }
        : {}),
    }
  },
  setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    markClientOnlyApp(nuxt)
    const resolver = createResolver(import.meta.url)
    const logger = useLogger('mobile')
    inlineModuleRuntime(nuxt, resolver)
    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))
    const prepare = !!nuxt.options._prepare

    // A Capacitor app cannot carry a same-origin session cookie to the API: Auth has to run as an OAuth client.
    // Checked once every module is installed (Auth may be installed after this module, as its dependency); the hooks
    // below that read `clientAuth` are registered after this one.
    let clientAuth = false
    nuxt.hook('modules:done', () => {
      if (!hasNuxtModule('@frigear-nu/auth', nuxt)) return
      const mode = resolveAuthMode(nuxt)
      if (mode !== 'client') {
        const why = mode === 'resource'
          ? 'which needs a server of the app\'s own, and a Capacitor app has none'
          : 'which needs a same-origin session cookie a Capacitor app cannot send'
        throw new Error(`[${MODULE_NAME}] \`@frigear-nu/auth\` runs in ${mode} mode, ${why}: set \`authentication.mode: 'client'\` in the app's config.`)
      }
      clientAuth = true
    })

    const configuredAppId = appIdOf(nuxt)
    if (!configuredAppId && !prepare) logger.warn(`\`mobile.appId\` is not set: using "${FALLBACK_APP_ID}". Set your app's reverse-DNS id.`)
    const appId = configuredAppId ?? FALLBACK_APP_ID
    const appName = options.appName ?? (nuxt.options as { capacitor?: { config?: { appName?: string } } }).capacitor?.config?.appName ?? appId

    // Capacitor serves a static build from the device.
    if (options.spa !== false) nuxt.options.ssr = false

    // Head: edge-to-edge (`viewport-fit=cover`) and no zoom on focusing a field with text under 16px.
    const head = nuxt.options.app.head
    const defaultViewport = 'width=device-width, initial-scale=1'
    const mobileViewport = 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover'
    if (!head.viewport || head.viewport === defaultViewport) head.viewport = mobileViewport
    head.meta ||= []
    // Nuxt renders the viewport from `head.meta` too; replace its default there, keep an app's own.
    for (const meta of head.meta) {
      if (meta.name === 'viewport' && meta.content === defaultViewport) meta.content = mobileViewport
    }
    const addMeta = (meta: { name: string, content: string, media?: string }) => {
      if (!head.meta!.some(existing => existing.name === meta.name && existing.media === meta.media)) head.meta!.push(meta)
    }
    addMeta({ name: 'format-detection', content: 'telephone=no' })
    addMeta({ name: 'theme-color', content: '#ffffff', media: '(prefers-color-scheme: light)' })
    addMeta({ name: 'theme-color', content: '#0a0a0a', media: '(prefers-color-scheme: dark)' })

    nuxt.options.css.push(resolver.resolve('./runtime/app/assets/mobile.css'))
    // Side slideovers are full height: `mobile.css` keeps their content clear of the status bar and the home indicator.
    const appConfig = nuxt.options.appConfig as { ui?: Record<string, unknown> }
    appConfig.ui = defu(appConfig.ui, {
      slideover: { variants: { side: { left: { content: 'mobile-slideover' }, right: { content: 'mobile-slideover' } } } },
    })
    if (options.appearance?.tapHighlight !== false) nuxt.options.css.push(resolver.resolve('./runtime/app/assets/tap-highlight.css'))
    if (options.appearance?.iosTypeScale !== false) nuxt.options.css.push(resolver.resolve('./runtime/app/assets/ios-type-scale.css'))

    const lanHost = lanHostOf(nuxt)
    if (lanHost) logger.info(`MOBILE_LAN build: localhost in the issuer and API base becomes ${lanHost}.`)

    const deepLinks = resolveDeepLinks({ appId, schemes: options.deepLinks?.schemes, hosts: options.deepLinks?.hosts })
    if (deepLinks.errors.length) throw new Error(`[${MODULE_NAME}] Invalid deep links:\n- ${deepLinks.errors.join('\n- ')}`)
    if (!appIdScheme(appId) && options.deepLinks?.schemes === undefined && !prepare) logger.warn(`The app id "${appId}" makes no URL scheme: set \`deepLinks.schemes\` (and \`authentication.client.native.scheme\`).`)
    const deepLinkSchemes = deepLinks.schemes
    const { splash, errors: splashErrors } = resolveSplashScreen(options.splashScreen)
    if (splashErrors.length) throw new Error(`[${MODULE_NAME}] Invalid splash screen:\n- ${splashErrors.join('\n- ')}`)
    const { host, errors: hostErrors } = resolveHostOption(options.host)
    if (hostErrors.length) throw new Error(`[${MODULE_NAME}] Invalid host:\n- ${hostErrors.join('\n- ')}`)
    const publicDefaults: MobilePublicConfig = {
      appId,
      appName,
      auth: false,
      nativeChrome: options.nativeChrome ?? 'ios',
      layout: options.layout ?? 'mobile',
      keepTabsAlive: options.keepTabsAlive !== false,
      tabTransitionDuration: Math.max(0, options.tabTransitionDuration ?? 180),
      pageTransitionDuration: Math.max(0, options.pageTransitionDuration ?? 300),
      pullToRefresh: options.pullToRefresh !== false,
      toasterOffset: options.appearance?.toasterOffset !== false,
      native: {
        statusBar: options.native?.statusBar !== false,
        keyboardAccessoryBar: options.native?.keyboardAccessoryBar !== false,
        switchHaptics: options.native?.switchHaptics !== false,
        backButton: options.native?.backButton !== false,
      },
      deepLinks: { hosts: deepLinks.hosts, schemes: deepLinkSchemes },
      splashScreen: {
        enabled: splash.enabled,
        logo: splash.logo,
        background: splash.background,
        minDuration: splash.minDuration,
        maxDuration: splash.maxDuration,
        native: splash.native,
      },
      lanHost: lanHost ?? '',
      host,
      persistentCache: {
        enabled: options.persistentCache !== false,
        maxAge: (typeof options.persistentCache === 'object' ? options.persistentCache.maxAge : undefined) ?? 7 * 24 * 60 * 60 * 1000,
        timeout: (typeof options.persistentCache === 'object' ? options.persistentCache.timeout : undefined) ?? 500,
      },
    }
    const publicConfig = nuxt.options.runtimeConfig.public as { mobile?: Partial<MobilePublicConfig> }
    publicConfig.mobile = defu(publicConfig.mobile, publicDefaults) as MobilePublicConfig
    // `useCachedFetch` / `useCachedAsyncData` (`@frigear-nu/ui`): in the app, `await` resolves at once when there is
    // something to show (a stale or restored response), so pages render without waiting for the network, also offline.
    // The website keeps `useFetch`'s waiting. An app can set `runtimeConfig.public.cachedFetch.instant: false`.
    const cachedFetchConfig = nuxt.options.runtimeConfig.public as { cachedFetch?: { instant?: boolean } }
    cachedFetchConfig.cachedFetch = defu(cachedFetchConfig.cachedFetch, { instant: true })

    // Native plugins are optional peers: `#mobile/native` only imports the installed ones.
    const installed = (pkg: string) => isPackageInstalled(pkg, nuxt.options.rootDir, nuxt.options.modulesDir)
    const plugins = Object.fromEntries((Object.keys(NATIVE_PLUGINS) as NativePluginName[])
      .map(key => [key, installed(NATIVE_PLUGINS[key].pkg)])) as Record<NativePluginName, boolean>
    defineVirtualRegistry(nuxt, {
      filename: 'mobile/native.mjs',
      alias: '#mobile/native',
      collect: () => plugins,
      contents: installed => nativeLoaderTemplate(installed, resolver.resolve('./runtime/shared/native')),
    })
    const shared = (file: string) => JSON.stringify(resolver.resolve(`./runtime/shared/${file}`))
    addTypeTemplate({
      filename: 'types/mobile.d.ts',
      getContents: () => `declare module '#mobile/native' {
  import type { NativePlugins } from ${shared('native')}
  export const plugins: { [K in keyof NativePlugins]: (() => Promise<NativePlugins[K]>) | null }
}
declare module '#mobile/splash' {
  const component: import('vue').Component
  export default component
}
declare module '#mobile/tabs' {
  import type { MobileTab } from ${JSON.stringify(resolver.resolve('./types'))}
  export const tabs: MobileTab[]
}
`,
    })

    // Optional modules' composables, with stand-ins when they are not installed.
    addOptionalImports(nuxt, '#mobile/optional', [
      { name: 'useAuth', available: () => clientAuth, fallback: 'undefined', fallbackType: `undefined | (() => { authenticated: import('vue').Ref<boolean>, isCallbackUrl: (url: string) => boolean })` },
      { name: 'useConfirmDialog', available: () => hasNuxtModule('@frigear-nu/ui', nuxt), fallback: 'undefined', fallbackType: `undefined | (() => (options: { title: string, description?: string, confirmText?: string, cancelText?: string, destructive?: boolean }) => Promise<boolean>)` },
      { name: 'useMenu', available: () => hasNuxtModule('@frigear-nu/menu', nuxt), fallback: 'undefined', fallbackType: `undefined | ((path: string) => { data: import('vue').Ref<import(${JSON.stringify(resolver.resolve('./runtime/shared/menu'))}).MenuItemLike[] | null | undefined> })` },
      // `persistentCache`: the cache of `useCachedFetch`, which is `@frigear-nu/ui`'s.
      { name: 'provideCachedFetchStorage', available: () => hasNuxtModule('@frigear-nu/ui', nuxt), fallback: 'undefined', fallbackType: `undefined | ((storage: unknown, options?: { maxAge?: number }) => void)` },
      { name: 'hydrateCachedFetch', available: () => hasNuxtModule('@frigear-nu/ui', nuxt), fallback: 'undefined', fallbackType: `undefined | ((options?: { timeout?: number }) => Promise<void>)` },
      { name: 'flushCachedFetch', available: () => hasNuxtModule('@frigear-nu/ui', nuxt), fallback: 'undefined', fallbackType: `undefined | (() => Promise<void>)` },
    ])

    // One tab registry: the app's `mobile.tabs`, then what modules added with `extendMobileTabs()`.
    let tabs: MobileTab[] = []
    nuxt.hook('modules:done', () => {
      // Follows the sign-in state of Auth in client mode; it no longer decides which tabs need a user.
      const auth = (options.auth ?? true) && clientAuth
      publicConfig.mobile!.auth = auth
      const nativeIcons = options.nativeChrome !== false && plugins.nativeNavigation
      const result = normalizeTabs([...(mobileOptionsOf(nuxt)?.tabs ?? []), ...(mobileOptionsOf(nuxt)?._tabs ?? [])], { nativeIcons })
      if (result.errors.length) throw new Error(`[${MODULE_NAME}] Invalid tabs:\n- ${result.errors.join('\n- ')}`)
      if (!prepare) for (const warning of result.warnings) logger.warn(warning)
      tabs = result.tabs
    })
    defineVirtualRegistry(nuxt, {
      filename: 'mobile/tabs.mjs',
      alias: '#mobile/tabs',
      collect: () => tabs,
      contents: tabsTemplate,
    })
    // A mobile app is public unless it adds rules: say so when Auth signs it in but nothing is guarded.
    nuxt.hook('pages:resolved', (pages) => {
      if (prepare || !clientAuth) return
      // The access route rule keys that need a user (`guest` is for signed-out visitors).
      const guards = ['authenticated', 'permission']
      const isGuard = (rule: unknown) => !!rule && typeof rule === 'object' && guards.some(key => key in rule && (rule as Record<string, unknown>)[key] !== false)
      const ruled = Object.values({ ...nuxt.options.routeRules, ...nuxt.options.nitro?.routeRules }).some(isGuard)
      const walk = (list: NuxtPage[]): boolean => list.some((page) => {
        const authorize = (page.meta as { authorize?: unknown } | undefined)?.authorize
        return (authorize !== undefined && authorize !== false && (typeof authorize !== 'object' || isGuard(authorize))) || walk(page.children ?? [])
      })
      if (!ruled && !walk(pages)) {
        // Page meta is only seen when it is a literal (`@frigear-nu/authorization` extracts `authorize`).
        logger.warn('Auth signs the app in, but no route rule or page requires a user: every page is public. Add `routeRules: { \'/**\': { authenticated: true } }` (with `@frigear-nu/authorization`) to stay signed in everywhere. (Pages that guard themselves with a computed `definePageMeta({ authorize })` are not seen here.)')
      }
    })
    nuxt.hook('pages:resolved', (pages) => {
      if (prepare || !tabs.length) return
      const paths: string[] = []
      const walk = (list: NuxtPage[], base = '') => list.forEach((page) => {
        const path = page.path.startsWith('/') ? page.path : `${base.replace(/\/$/, '')}/${page.path}`
        paths.push(path)
        if (page.children) walk(page.children, path)
      })
      walk(pages)
      for (const id of findTabsWithoutPage(tabs, paths)) {
        logger.warn(`Tab "${id}" opens ${tabs.find(tab => tab.id === id)?.to}, which is not a page of the app.`)
      }
    })

    addImports([
      { name: 'useCapacitor', from: resolver.resolve('./runtime/app/composables/useCapacitor') },
      { name: 'useMobileTabs', from: resolver.resolve('./runtime/app/composables/useMobileTabs') },
      { name: 'useMobileChrome', from: resolver.resolve('./runtime/app/composables/useMobileChrome') },
      { name: 'useMobileNavbarActions', from: resolver.resolve('./runtime/app/composables/useMobileNavbarActions') },
      { name: 'useMobileToaster', from: resolver.resolve('./runtime/app/composables/useMobileToaster') },
      { name: 'useNative', from: resolver.resolve('./runtime/app/composables/useNative') },
      { name: 'onTabEnter', from: resolver.resolve('./runtime/app/composables/onTabEnter') },
      { name: 'onMobileRefresh', from: resolver.resolve('./runtime/app/composables/onMobileRefresh') },
      { name: 'useMobileSplash', from: resolver.resolve('./runtime/app/composables/useMobileSplash') },
      { name: 'useMobileHost', from: resolver.resolve('./runtime/app/composables/useMobileHost') },
      { name: 'useNfc', from: resolver.resolve('./runtime/app/composables/useNfc') },
      { name: 'NfcErrorCode', from: resolver.resolve('./runtime/app/composables/useNfc'), type: true },
    ])
    for (const name of ['MobileTabBar', 'MobileSidebar', 'MobileHeader', 'MobileFab']) {
      addComponent({ name, filePath: resolver.resolve(`./runtime/app/components/${name}.vue`) })
    }

    // The splash screen: the app's `MobileSplashScreen` (app/components/Mobile/SplashScreen.vue) wins over this one.
    addComponent({ name: 'MobileSplashScreen', filePath: resolver.resolve('./runtime/app/components/MobileSplashScreen.vue'), priority: -1 })
    if (splash.enabled) {
      nuxt.options.css.push(resolver.resolve('./runtime/app/assets/splash.css'))
      // By name through `#components`, so an app's component of that name is the one mounted.
      const template = addTemplate({
        filename: 'mobile/splash.mjs',
        getContents: () => `import { ${splash.component} } from '#components'\nexport default ${splash.component}\n`,
      })
      nuxt.options.alias['#mobile/splash'] = template.dst
      nuxt.hook('components:extend', (components) => {
        if (!components.some(component => component.pascalName === splash.component)) {
          throw new Error(`[${MODULE_NAME}] \`splashScreen.component\` is "${splash.component}", but the app has no component of that name.`)
        }
      })
      addPlugin({ src: resolver.resolve('./runtime/app/plugins/splash.client'), mode: 'client' })
    }
    addPlugin({ src: resolver.resolve('./runtime/app/plugins/mobile.client'), mode: 'client' })
    if (options.nativeChrome !== false && plugins.nativeNavigation) {
      addPlugin({ src: resolver.resolve('./runtime/app/plugins/native-navigation.client'), mode: 'client' })
    }
    // `mobile.host`: what the app has no page for opens on the website. Without a URL of its own it needs Auth's issuer.
    if (host.enabled) {
      addPlugin({ src: resolver.resolve('./runtime/app/plugins/host.client'), mode: 'client' })
      if (!host.url) {
        nuxt.hook('modules:done', () => {
          if (!clientAuth && !prepare) logger.warn('`mobile.host: true` opens pages on the issuer of `@frigear-nu/auth` in client mode, which the app does not configure: set `mobile.host` to the website\'s URL.')
        })
      }
    }
    // `persistentCache`: `useCachedFetch` responses on disk. Needs `@frigear-nu/ui` (whose cache it is) and the plugin.
    const persistentCache = options.persistentCache !== false && plugins.filesystem
    nuxt.hook('modules:done', () => {
      if (persistentCache && hasNuxtModule('@frigear-nu/ui', nuxt)) {
        addPlugin({ src: resolver.resolve('./runtime/app/plugins/persistent-cache.client'), mode: 'client' })
      }
    })
    if (plugins.app) {
      if (deepLinkSchemes.length || deepLinks.hosts.length) {
        addPlugin({ src: resolver.resolve('./runtime/app/plugins/deep-links.client'), mode: 'client' })
      }
      if (options.native?.backButton !== false) addPlugin({ src: resolver.resolve('./runtime/app/plugins/back-button.client'), mode: 'client' })
    }

    // The `mobile` layout, unless the app (or a layer) has one of that name; also the default layout when the app has none.
    const layout = options.layout ?? 'mobile'
    if (layout) {
      nuxt.hook('app:resolve', (app) => {
        app.layouts[layout] ||= { name: layout, file: resolver.resolve('./runtime/app/layouts/mobile.vue') }
        app.layouts.default ||= { ...app.layouts[layout], name: 'default' }
      })
    }

    // What the `frigear-mobile` CLI needs, and the doctor's checks on dev / build start.
    const nfc = resolveNfc(options.nfc)
    const manifest = (): MobileNativeManifest => {
      const client = (nuxt.options.runtimeConfig.public as { authentication?: { client?: { nativeRedirectUri?: string } } }).authentication?.client
      const redirectUri = client?.nativeRedirectUri ?? ''
      return {
        appId,
        appName,
        redirectUri,
        schemes: resolveSchemes(redirectUri, deepLinkSchemes),
        hosts: deepLinks.hosts,
        allowLocalNetworking: options.ios?.allowLocalNetworking !== false,
        plugins: usedPlugins({
          nativeChrome: options.nativeChrome !== false,
          statusBar: options.native?.statusBar !== false,
          keyboardAccessoryBar: options.native?.keyboardAccessoryBar !== false,
          splashScreen: splash.native,
          oauth: clientAuth,
          host: host.enabled,
          persistentCache: options.persistentCache !== false && hasNuxtModule('@frigear-nu/ui', nuxt),
          nfc: !!nfc,
        }),
        nfc,
      }
    }
    addTemplate({ filename: 'mobile/native.json', write: true, getContents: () => `${JSON.stringify(manifest(), null, 2)}\n` })

    if (options.doctor !== false && !prepare && !nuxt.options.test) {
      nuxt.hook('modules:done', () => {
        const rootDir = nuxt.options.rootDir
        const read = (path: string) => (existsSync(join(rootDir, path)) ? readFileSync(join(rootDir, path), 'utf8') : null)
        let packageJson = null
        try {
          packageJson = JSON.parse(read('package.json') ?? 'null')
        }
        catch {
          // Not this module's problem.
        }
        for (const finding of runDoctor({ manifest: manifest(), packageJson, readFile: read })) {
          if (finding.level === 'info') logger.info(finding.message)
          else logger.warn(finding.message)
        }
      })
    }
  },
})
