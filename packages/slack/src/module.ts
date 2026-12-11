import { resolve } from 'node:path'
import {
  addServerImports,
  addServerImportsDir,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
  useLogger,
} from '@nuxt/kit'
import {
  addModuleRoutes,
  bundleServerDependencies,
  defineVirtualRegistry,
  inlineModuleRuntime,
  registerDatabaseTable,
  registerModule,
} from '@frigear-nu/module-kit/utils'
import type {
  ModuleOptions,
  RegisteredSlackHandler,
  SlackInstalledContext,
  SlackLinkedContext,
  SlackRuntimeConfig,
  SlackUninstalledContext,
} from './types'
import { getRegisteredSlackHandlers, slackHandlersTemplate } from './runtime/utils/register'
import { scanSlackHandlers } from './runtime/utils/scan'
import { SLACK_DEFAULT_TEXTS } from './runtime/utils/defaults'

export type * from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    slack?: ModuleOptions
  }

  interface NuxtOptions {
    slack?: ModuleOptions & { _handlers?: RegisteredSlackHandler[] }
  }

  interface RuntimeConfig {
    slack: SlackRuntimeConfig
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /** OAuth mode: the app was installed into a workspace (or an org). Record it in your database here. */
    'slack:installed': (context: SlackInstalledContext) => void | Promise<void>
    /** The app was uninstalled from a workspace, or its bot token revoked. */
    'slack:uninstalled': (context: SlackUninstalledContext) => void | Promise<void>
    /** A Slack user was linked to an app user. */
    'slack:linked': (context: SlackLinkedContext) => void | Promise<void>
    /** A Slack user's link was removed. */
    'slack:unlinked': (context: SlackLinkedContext) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/slack'
export const DEFAULT_SLACK_ROUTE_BASE = '/api/slack'

export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'slack' },
  defaults: {
    routeBase: DEFAULT_SLACK_ROUTE_BASE,
    handlersDir: 'server/slack',
    storage: 'slack',
  },
  moduleDependencies: {
    '@frigear-nu/module-kit': { version: '>=0.0.1' },
    // Account linking: the signed-in user (Auth) and the link table (NuxtHub's database).
    '@frigear-nu/auth': { version: '>=0.0.1', optional: true },
    '@nuxthub/core': { version: '>=0.10', optional: true },
  },
  async setup(options, nuxt) {
    const logger = useLogger('slack')
    const resolver = createResolver(import.meta.url)
    registerModule(MODULE_NAME, nuxt)
    inlineModuleRuntime(nuxt, resolver)

    const routeBase = `/${(options.routeBase || DEFAULT_SLACK_ROUTE_BASE).replace(/^\/+|\/+$/g, '')}`
    const defaults = {
      appHome: options.defaults?.appHome ?? true,
      help: options.defaults?.help ?? true,
      linking: options.defaults?.linking ?? true,
      uninstall: options.defaults?.uninstall ?? true,
    }

    // Linking needs a signed-in user (Auth) and a table (NuxtHub's database). Auth can be installed after this module
    // (as another module's dependency), so it is decided once every module is done; without either, it is off, said once.
    const hasDb = !!(nuxt.options as { hub?: { db?: unknown } }).hub?.db
    const linkingOn = () => defaults.linking && hasDb && hasNuxtModule('@frigear-nu/auth', nuxt)

    const existing = (nuxt.options.runtimeConfig as { slack?: Partial<SlackRuntimeConfig> }).slack ?? {}
    nuxt.options.runtimeConfig.slack = {
      signingSecret: existing.signingSecret ?? '',
      botToken: existing.botToken ?? '',
      clientId: existing.clientId ?? '',
      clientSecret: existing.clientSecret ?? '',
      stateSecret: existing.stateSecret ?? '',
      appUrl: existing.appUrl ?? '',
      routeBase,
      storage: options.storage || 'slack',
      linking: false,
      defaults,
      text: { ...SLACK_DEFAULT_TEXTS, ...options.defaults?.text },
      manifest: { ...options.manifest },
    }

    nuxt.hook('nitro:config', (config) => {
      bundleServerDependencies(nuxt, config, ['slack-edge', 'slack-web-api-client'])
    })

    // Handler files: every layer's `handlersDir`, then what modules registered. Scanned once; a new file needs a restart.
    const dirs = nuxt.options._layers.map(layer => resolve(layer.config.rootDir, options.handlersDir || 'server/slack'))
    const scanned = await scanSlackHandlers([...new Set(dirs)])
    defineVirtualRegistry(nuxt, {
      filename: '#slack/handlers',
      target: 'server',
      collect: () => {
        const all = [...scanned, ...getRegisteredSlackHandlers(nuxt)]
        return all.filter((entry, index) => all.findIndex(other => other.file === entry.file) === index)
      },
      contents: entries => slackHandlersTemplate(entries, nuxt.options.rootDir),
    })
    defineVirtualRegistry(nuxt, {
      filename: '#slack/links',
      target: 'server',
      collect: () => linkingOn(),
      contents: on => on
        ? `export { slackDbLinkStore as linkStore } from ${JSON.stringify(resolver.resolve('./runtime/server/link-store'))}\n`
        : 'export const linkStore = null\n',
    })
    // Auth's helpers for the link route, only when it is installed.
    defineVirtualRegistry(nuxt, {
      filename: '#slack/auth',
      target: 'server',
      collect: () => linkingOn(),
      contents: on => on
        ? 'import { getAuth, getLoginPath } from \'#imports\'\nexport const slackAuth = { getAuth, getLoginPath }\n'
        : 'export const slackAuth = null\n',
    })
    const types = JSON.stringify(resolver.resolve('./types'))
    addTypeTemplate({
      filename: 'types/slack-handlers.d.ts',
      getContents: () => `declare module '#slack/handlers' {
  export const handlers: import(${types}).SlackRegistryEntry[]
}
declare module '#slack/links' {
  export const linkStore: import(${types}).SlackLinkStore | null
}
declare module '#slack/auth' {
  export const slackAuth: import(${types}).SlackAuthBridge | null
}
`,
    }, { nitro: true, nuxt: true })
    // The runtime hooks again, generated: Nitro's server tsconfig does not load module types, so without this an app's
    // `nitroApp.hooks.hook('slack:installed', ...)` does not typecheck.
    addTypeTemplate({
      filename: 'types/slack-hooks.d.ts',
      getContents: () => `declare module 'nitropack/types' {
  interface NitroRuntimeHooks {
    'slack:installed': (context: import(${types}).SlackInstalledContext) => void | Promise<void>
    'slack:uninstalled': (context: import(${types}).SlackUninstalledContext) => void | Promise<void>
    'slack:linked': (context: import(${types}).SlackLinkedContext) => void | Promise<void>
    'slack:unlinked': (context: import(${types}).SlackLinkedContext) => void | Promise<void>
  }
}
export {}
`,
    }, { nitro: true, nuxt: true })

    // NuxtHub builds its schema once every module is done, so the table is registered now and skipped then if linking
    // turned out to be off.
    if (defaults.linking && hasDb) {
      const whenLinking = Object.create(nuxt) as typeof nuxt
      whenLinking.hook = ((name: Parameters<typeof nuxt.hook>[0], fn: (...args: never[]) => unknown) =>
        nuxt.hook(name, ((...args: never[]) => linkingOn() ? fn(...args) : undefined) as never)) as typeof nuxt.hook
      registerDatabaseTable(whenLinking, { resolver, schema: dialect => `./runtime/server/db/links.${dialect}` })
    }

    addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    const utils = (file: string, names: string[]) => names.map(name => ({ name, from: resolver.resolve(`./runtime/utils/${file}`) }))
    addServerImports([
      ...utils('define', [
        'defineSlackCommand',
        'defineSlackEvent',
        'defineSlackAction',
        'defineSlackView',
        'defineSlackShortcut',
        'defineSlackMessage',
        'defineSlackOptions',
        'defineSlackMiddleware',
        'defineSlackAssistant',
      ]),
      ...utils('registry', ['onSlackApp', 'defineSlackUserResolver']),
      ...utils('args', ['slackArgs']),
      ...utils('blocks', ['slackBlocks']),
      ...utils('text', ['slackText']),
      ...utils('views', ['slackViewValues', 'slackViewErrors', 'slackViewMetadata']),
      ...utils('actions', ['slackActionValue', 'slackActionValues']),
      ...utils('messages', ['isSlackDirectMessage', 'isSlackThreadReply', 'isSlackBotMessage', 'isSlackPostedMessage']),
    ])

    addModuleRoutes(resolver, [
      { method: 'post', path: 'events', file: 'events.post' },
      { method: 'get', path: 'install', file: 'install.get' },
      { method: 'get', path: 'oauth_redirect', file: 'oauth-redirect.get' },
      ...((options.manifestRoute ?? nuxt.options.dev) ? [{ method: 'get' as const, path: 'manifest', file: 'manifest.get' }] : []),
    ], { base: routeBase })

    nuxt.hook('modules:done', () => {
      const linking = linkingOn()
      nuxt.options.runtimeConfig.slack.linking = linking
      if (linking) {
        addModuleRoutes(resolver, [
          { method: 'get', path: 'link', file: 'link' },
          { method: 'post', path: 'link', file: 'link' },
        ], { base: routeBase })
      }
      else if (defaults.linking && !nuxt.options._prepare) {
        const missing = [!hasNuxtModule('@frigear-nu/auth', nuxt) && '`@frigear-nu/auth`', !hasDb && 'a NuxtHub database (`hub.db`)'].filter(Boolean)
        logger.info(`Slack account linking is off: it needs ${missing.join(' and ')}. Set \`slack.defaults.linking: false\` to silence this.`)
      }
    })
  },
})
