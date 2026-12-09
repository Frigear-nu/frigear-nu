import {
  addServerImports,
  addServerImportsDir,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
} from '@nuxt/kit'
import type Stripe from 'stripe'
import {
  addModuleRoutes,
  defineVirtualRegistry,
  registerModule,
  extendDatabaseTable,
  inlineModuleRuntime,
  registerDatabaseTable,
} from '@frigear-nu/module-kit/utils'
import type {
  ModuleOptions,
  RegisteredStripeAccountResolver,
  RegisteredStripeEventHandler,
  StripeEventHandlerContext,
  StripePublicRuntimeConfig,
  StripeRuntimeConfig,
} from './types'

export type {
  ModuleOptions,
  StripeEventType,
  StripeEventOf,
  StripeEventHandler,
  StripeEventHandlerContext,
  RegisteredStripeEventHandler,
  RegisteredStripeAccountResolver,
  StripeRuntimeConfig,
  StripePublicRuntimeConfig,
  StripeAccount,
  StripeAccountsMode,
  StripeAccountResolveInput,
  StripeAccountResolver,
  StripeAccountClient,
  StripeAccountOptions,
} from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    stripe?: ModuleOptions
  }

  interface NuxtOptions {
    stripe?: ModuleOptions & {
      _handlers?: RegisteredStripeEventHandler[]
      _accountResolver?: RegisteredStripeAccountResolver
    }
  }

  interface RuntimeConfig {
    stripe: StripeRuntimeConfig
  }

  interface PublicRuntimeConfig {
    stripe: StripePublicRuntimeConfig
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /** Fired for every verified, not-yet-processed Stripe webhook event, once handlers have been dispatched. */
    'stripe:event': (event: Stripe.Event, ctx: StripeEventHandlerContext) => void | Promise<void>
  }
}

/** The Stripe API version this package is written against (matches the pinned `stripe` SDK). */
export const STRIPE_API_VERSION = '2026-09-30.endive'

export const DEFAULT_WEBHOOK_PATH = '/api/stripe/webhook'

/** The account id of static mode, where the keys come from runtime config. */
export const STRIPE_DEFAULT_ACCOUNT_ID = 'default'

const DEFAULT_HANDLER_ORDER = 100

export default defineNuxtModule<ModuleOptions>({
  meta: { name: '@frigear-nu/stripe', configKey: 'stripe' },
  defaults: {
    settings: { webhookPath: DEFAULT_WEBHOOK_PATH, accounts: 'static' },
  },
  moduleDependencies: {
    '@nuxthub/core': {
      version: '>=0.10',
      // The webhook stores processed event ids in NuxtHub KV.
      defaults: { kv: true },
    },
    '@frigear-nu/module-kit': {
      version: '>=0.0.1',
    },
    '@frigear-nu/users': {
      version: '>=0.0.1',
    },
  },
  async setup(options, nuxt) {
    registerModule('@frigear-nu/stripe', nuxt)
    const resolver = createResolver(import.meta.url)
    const configuredPath = options.settings?.webhookPath || DEFAULT_WEBHOOK_PATH
    const webhookPath = configuredPath.startsWith('/') ? configuredPath : `/${configuredPath}`
    const accounts = options.settings?.accounts ?? 'static'
    if (accounts !== 'static' && accounts !== 'dynamic') {
      throw new Error(`[@frigear-nu/stripe] \`stripe.settings.accounts\` must be 'static' or 'dynamic', got ${JSON.stringify(accounts)}.`)
    }
    const dynamic = accounts === 'dynamic'

    if (!nuxt.options.hub?.kv) {
      throw new Error('[@frigear-nu/stripe] NuxtHub KV is required for webhook idempotency. Set `hub: { kv: true }` in your Nuxt config.')
    }

    const runtimeConfig = nuxt.options.runtimeConfig
    runtimeConfig.stripe = {
      secretKey: '',
      webhookSecret: '',
      apiVersion: STRIPE_API_VERSION,
      ...runtimeConfig.stripe,
    }
    runtimeConfig.public.stripe = {
      publishableKey: '',
      ...runtimeConfig.public.stripe,
    }

    // `webhookPath` is registered at a Stripe endpoint, so it is configurable and ignores the `/api/stripe` base.
    addModuleRoutes(resolver, [{ method: 'post', path: webhookPath, file: 'webhook.post' }], { base: '/api/stripe' })
    if (dynamic) {
      // One webhook endpoint per account in Stripe (`<webhookPath>/<account id>`), so the account is known before the
      // signature is checked. The plain path stays, for resolvers that find the account from the request itself.
      addModuleRoutes(resolver, [
        { method: 'post', path: `${webhookPath.replace(/\/+$/, '')}/:account`, file: 'webhook.post' },
        // The publishable key of the request's account, for Stripe.js (static mode has it in public runtime config).
        { method: 'get', path: 'publishable-key', file: 'publishable-key.get' },
      ], { base: '/api/stripe' })
    }

    addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    inlineModuleRuntime(nuxt, resolver)
    addServerImports([
      { name: 'onStripeEvent', from: resolver.resolve('./runtime/utils/registry') },
      { name: 'defineStripeEventHandler', from: resolver.resolve('./runtime/utils/handlers') },
      { name: 'defineStripeAccountResolver', from: resolver.resolve('./runtime/utils/accounts') },
    ])

    addTypeTemplate({
      filename: 'types/stripe-handlers.d.ts',
      getContents: () => `declare module '#stripe/handlers' {
  import type { StripeEventHandler } from ${JSON.stringify(resolver.resolve('./types'))}
  export const handlers: Array<{ events: string[] | '*', order?: number, handler: StripeEventHandler }>
}
`,
    })

    // Modules (and host apps) subscribe through `registerStripeEventHandler` during their own
    // `setup()`, in any order. Once every module is done, bundle all registered handler files into
    // one virtual module that the webhook route imports - no runtime scanning, Workers friendly.
    defineVirtualRegistry(nuxt, {
      filename: '#stripe/handlers',
      target: 'server',
      collect: () => (Array.isArray(nuxt.options.stripe?._handlers) ? nuxt.options.stripe._handlers : []),
      contents: registered => `
${registered.map((entry, index) => `import handler${index} from ${JSON.stringify(entry.handler)}`).join('\n')}
export const handlers = [${registered.map((entry, index) =>
  `{ events: ${JSON.stringify(entry.events)}, order: ${entry.order ?? DEFAULT_HANDLER_ORDER}, handler: handler${index} }`,
).join(', ')}]
`,
    })

    addTypeTemplate({
      filename: 'types/stripe-accounts.d.ts',
      getContents: () => `declare module '#stripe/accounts' {
  import type { StripeAccountResolver, StripeAccountsMode } from ${JSON.stringify(resolver.resolve('./types'))}
  export const mode: StripeAccountsMode
  export const resolver: StripeAccountResolver | undefined
}
`,
    }, { nuxt: true, nitro: true })

    // The accounts mode and the resolver registered through `registerStripeAccountResolver` (dynamic mode), bundled
    // once every module is done, like the handlers.
    defineVirtualRegistry(nuxt, {
      filename: '#stripe/accounts',
      target: 'server',
      collect: () => (dynamic ? nuxt.options.stripe?._accountResolver : undefined),
      contents: registered => registered
        ? `import resolver from ${JSON.stringify(registered.file)}\nexport const mode = 'dynamic'\nexport { resolver }\n`
        : `export const mode = ${JSON.stringify(accounts)}\nexport const resolver = undefined\n`,
    })

    extendDatabaseTable(nuxt, {
      resolver,
      file: dialect => `./runtime/server/db/schema.${dialect}`,
    })
    if (dynamic) {
      // A customer per (account, user). Static mode adds no table, so existing apps need no migration.
      registerDatabaseTable(nuxt, {
        resolver,
        schema: dialect => `./runtime/server/db/customers.${dialect}`,
      })
    }
  },
})
