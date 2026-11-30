import {
  addComponentsDir,
  addImports,
  addNitroPlugin,
  addServerImportsDir,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
} from '@nuxt/kit'
import {
  addModulePages,
  addModuleRoutes,
  addOptionalMenuSource,
  defineVirtualRegistry,
  inlineModuleRuntime,
  registerDatabaseTable,
  registerLocales,
  registerModule,
  registerTailwindSource,
  resolvePagePath,
} from '@frigear-nu/module-kit/utils'
import { addAuthResolver, registerAccess } from '@frigear-nu/auth/utils'
import { extendNotificationTopics } from '@frigear-nu/notify/utils'
import { smsAccess } from './runtime/access'
import { buildSmsRegistry } from './runtime/utils/registry'
import type { BuiltSmsRegistry } from './runtime/utils/registry'
import { SMS_BROADCAST_TOPIC, SMS_DEVICE_TOKEN_PREFIX } from './runtime/utils'
import { resolveSmsDatabase, smsModuleDependencies } from './build'
import type {
  ModuleOptions,
  SmsDeviceStatusContext,
  SmsExtension,
  SmsMessageContext,
  SmsPublicConfig,
  SmsReceivedContext,
  SmsRuntimeConfig,
} from './types'

export type * from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    sms?: ModuleOptions
  }

  interface RuntimeConfig {
    sms: SmsRuntimeConfig
  }

  interface PublicRuntimeConfig {
    sms: SmsPublicConfig
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /** A text came in and was stored (once per provider message id: a retry fires nothing). */
    'sms:received': (ctx: SmsReceivedContext) => void | Promise<void>
    /** A provider (or a phone) took a message. */
    'sms:sent': (ctx: SmsMessageContext) => void | Promise<void>
    /** A provider (or a phone) reported a message delivered. */
    'sms:delivered': (ctx: SmsMessageContext) => void | Promise<void>
    /** A message could not be sent by any number, or its provider reported it failed. */
    'sms:failed': (ctx: SmsMessageContext) => void | Promise<void>
    /** A paired phone came online (a heartbeat) or went offline (`sms:sweep`). */
    'sms:device:status': (ctx: SmsDeviceStatusContext) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/sms'
const DEFAULT_CRON = '* * * * *'

type SmsInNuxt = ModuleOptions & { _extensions?: SmsExtension[] }

/** The built-in providers: Twilio always, the paired phones with the database. */
function builtInExtension(resolve: (path: string) => string, database: boolean): SmsExtension {
  return {
    providers: [
      ...(database ? [{ type: 'device', label: { da: 'Telefoner', en: 'Phones' }, icon: 'i-lucide-smartphone', adapter: resolve('./runtime/providers/device') }] : []),
      {
        type: 'twilio',
        label: 'Twilio',
        icon: 'i-lucide-message-square-text',
        adapter: resolve('./runtime/providers/twilio'),
        configSchema: [
          { key: 'accountSid', label: 'Account SID', placeholder: 'AC…', required: true },
          { key: 'authToken', label: { da: 'Auth-token', en: 'Auth token' }, secret: true, required: true },
          { key: 'messagingServiceSid', label: 'Messaging Service SID', placeholder: 'MG…', description: { da: 'Valgfri: send gennem en Messaging Service i stedet for nummeret.', en: 'Optional: send through a Messaging Service instead of the number.' } },
        ],
      },
    ],
  }
}

function serverRegistryTemplate(registry: BuiltSmsRegistry): string {
  const types = Object.keys(registry.adapters)
  const lines = types.map((type, index) => `import adapter${index} from ${JSON.stringify(registry.adapters[type])}`)
  lines.push(`export const types = ${JSON.stringify(registry.types)}`)
  lines.push(`export const adapters = {${types.map((type, index) => `${JSON.stringify(type)}: adapter${index}`).join(', ')}}`)
  return `${lines.join('\n')}\n`
}

export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'sms' },
  defaults: {
    database: 'auto',
    pages: {},
  },
  moduleDependencies: smsModuleDependencies,
  async setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    const resolver = createResolver(import.meta.url)
    const hasHubDb = !!(nuxt.options as { hub?: { db?: unknown } }).hub?.db
    const database = resolveSmsDatabase(options.database, hasHubDb)

    // `system-admin:*`, `sms:broadcast`, `sms:pair` (+ the `sms-pair` scope) and the phones' `sms:device`.
    registerAccess(nuxt, smsAccess, { from: MODULE_NAME })
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))
    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    inlineModuleRuntime(nuxt, resolver)

    // --- Runtime config: config providers and the secret key (NUXT_SMS_*) --------------------------------------------
    const existing = (nuxt.options.runtimeConfig as { sms?: Partial<SmsRuntimeConfig> }).sms ?? {}
    nuxt.options.runtimeConfig.sms = {
      secretKey: existing.secretKey ?? '',
      database,
      providers: { ...existing.providers, ...options.providers },
      claimTimeoutSeconds: options.claimTimeoutSeconds ?? existing.claimTimeoutSeconds ?? 60,
      iosClaimTimeoutSeconds: options.iosClaimTimeoutSeconds ?? existing.iosClaimTimeoutSeconds ?? 600,
      offlineAfterMinutes: options.offlineAfterMinutes ?? existing.offlineAfterMinutes ?? 5,
      retentionDays: options.retentionDays ?? existing.retentionDays ?? 90,
      batchSize: options.batchSize ?? existing.batchSize ?? 100,
    }

    // --- Provider registry -------------------------------------------------------------------------------------------
    // Built-ins, then every module's `extendSms`, then the host's `extraProviders`: a later type replaces an earlier
    // one. Read once every module is done; an invalid one fails the build.
    let built: BuiltSmsRegistry | undefined
    const registryOf = (): BuiltSmsRegistry => {
      if (built) return built
      const stash = (nuxt.options as unknown as { sms?: SmsInNuxt }).sms?._extensions ?? []
      const { registry, issues } = buildSmsRegistry([
        builtInExtension(path => resolver.resolve(path), database),
        ...stash,
        { providers: options.extraProviders },
      ])
      if (issues.length) throw new Error(`[${MODULE_NAME}] Invalid SMS providers:\n- ${issues.join('\n- ')}`)
      built = registry
      return registry
    }
    nuxt.hook('modules:done', () => {
      registryOf()
    })
    defineVirtualRegistry(nuxt, { filename: '#sms/server-registry', target: 'server', collect: registryOf, contents: serverRegistryTemplate })
    // NuxtHub's database, only with `sms.database`: an app without it never imports `@nuxthub/db`.
    defineVirtualRegistry(nuxt, {
      filename: '#sms/db',
      target: 'server',
      collect: () => database,
      contents: on => on ? `import { db, schema } from '@nuxthub/db'\nexport const smsDb = { db, schema }\n` : 'export const smsDb = null\n',
    })
    // Push to the phones (`@frigear-nu/push`), when it is installed.
    defineVirtualRegistry(nuxt, {
      filename: '#sms/push',
      target: 'server',
      collect: () => database && hasNuxtModule('@frigear-nu/push', nuxt),
      contents: on => on
        ? `import { sendPushToOwners, registerPushDeviceForOwner, removePushDevicesOfOwner } from '#imports'\nexport const smsPush = { sendPushToOwners, registerPushDeviceForOwner, removePushDevicesOfOwner }\n`
        : 'export const smsPush = null\n',
    })
    const types = JSON.stringify(resolver.resolve('./types'))
    addTypeTemplate({
      filename: 'types/sms-registry.d.ts',
      getContents: () => `declare module '#sms/server-registry' {
  import type { SmsProviderAdapter, SmsProviderTypeDto } from ${types}
  export const types: Record<string, SmsProviderTypeDto>
  export const adapters: Record<string, SmsProviderAdapter>
}
declare module '#sms/db' {
  export const smsDb: ${database ? `{ db: typeof import('@nuxthub/db').db, schema: typeof import('@nuxthub/db').schema }` : 'null'}
}
declare module '#sms/push' {
  export const smsPush: import(${types}).SmsPushBridge | null
}
`,
    }, { nitro: true, nuxt: true })

    addServerImportsDir(resolver.resolve('./runtime/server/utils'))

    // --- Routes that work without the database: config providers, test send, webhooks ---------------------------------
    addModuleRoutes(resolver, [
      { method: 'get', path: 'provider-types', file: 'admin/provider-types.get' },
      { method: 'get', path: 'providers', file: 'admin/providers.get' },
      { method: 'post', path: 'providers/:id/test', file: 'admin/provider-test.post' },
      // The numbers a message can go out from, for a "From" picker (campaigns): config numbers, and database ones with it.
      { method: 'get', path: 'send-numbers', file: 'admin/send-numbers.get' },
    ], { base: '/api/admin/sms' })
    addModuleRoutes(resolver, [
      { method: 'post', path: 'webhooks/:id/inbound', file: 'webhooks/inbound.post' },
      { method: 'post', path: 'webhooks/:id/status', file: 'webhooks/status.post' },
    ], { base: '/api/sms' })

    if (database) {
      registerDatabaseTable(nuxt, { resolver, schema: dialect => `./runtime/server/db/schema.${dialect}` })

      // Paired phones authenticate with `smd_…` tokens: a device principal holding only `sms:device`.
      addAuthResolver(nuxt, { name: 'sms-device', prefix: SMS_DEVICE_TOKEN_PREFIX, resolver: resolver.resolve('./runtime/server/resolvers/device') })

      addModuleRoutes(resolver, [
        { method: 'post', path: 'providers', file: 'admin/providers.post' },
        { method: 'patch', path: 'providers/:id', file: 'admin/provider.patch' },
        { method: 'delete', path: 'providers/:id', file: 'admin/provider.delete' },
        { method: 'get', path: 'numbers', file: 'admin/numbers.get' },
        { method: 'post', path: 'numbers', file: 'admin/numbers.post' },
        { method: 'patch', path: 'numbers/:id', file: 'admin/number.patch' },
        { method: 'delete', path: 'numbers/:id', file: 'admin/number.delete' },
        { method: 'get', path: 'devices', file: 'admin/devices.get' },
        { method: 'post', path: 'devices', file: 'admin/devices.post' },
        { method: 'patch', path: 'devices/:id', file: 'admin/device.patch' },
        { method: 'delete', path: 'devices/:id', file: 'admin/device.delete' },
        { method: 'post', path: 'devices/:id/pairing', file: 'admin/device-pairing.post' },
        { method: 'post', path: 'devices/:id/revoke', file: 'admin/device-revoke.post' },
        { method: 'get', path: 'messages', file: 'admin/messages.get' },
        { method: 'get', path: 'broadcasts', file: 'admin/broadcasts.get' },
        { method: 'post', path: 'broadcasts', file: 'admin/broadcasts.post' },
        { method: 'post', path: 'broadcasts/preview', file: 'admin/broadcast-preview.post' },
      ], { base: '/api/admin/sms' })
      addModuleRoutes(resolver, [
        { method: 'post', path: 'pair', file: 'pair.post' },
        { method: 'post', path: 'unlock', file: 'unlock.post' },
        { method: 'post', path: 'device/heartbeat', file: 'device/heartbeat.post' },
        { method: 'post', path: 'device/outbox/claim', file: 'device/claim.post' },
        { method: 'post', path: 'device/outbox/:id/result', file: 'device/result.post' },
        { method: 'post', path: 'device/inbound', file: 'device/inbound.post' },
        { method: 'post', path: 'device/send', file: 'device/send.post' },
        { method: 'patch', path: 'device/channels', file: 'device/channels.patch' },
        { method: 'post', path: 'device/push', file: 'device/push.post' },
      ], { base: '/api/sms' })

      // Light mass sends honour the people's choice for this topic (SMS only).
      extendNotificationTopics(nuxt, [{
        id: SMS_BROADCAST_TOPIC,
        label: { da: 'SMS til grupper', en: 'Text messages to groups' },
        labelKey: 'sms.topics.broadcast',
        description: { da: 'Beskeder fra arrangørerne til et hold, en rolle eller en operation.', en: 'Messages from the organisers to a team, a role or an operation.' },
        descriptionKey: 'sms.topics.broadcastDescription',
        channels: ['sms'],
        defaults: { email: false, sms: true, push: false },
      }])

      // --- Tasks: claim timeouts / offline phones / retention, and the deferred queue (every minute) -----------------
      const cron = options.cron === undefined ? DEFAULT_CRON : options.cron
      const tasks = [
        { name: 'sms:sweep', handler: './runtime/server/tasks/sweep', description: 'Fail over unclaimed phone messages, mark silent phones offline and prune old messages.' },
        { name: 'sms:deliver', handler: './runtime/server/tasks/deliver', description: 'Send a batch of queued SMS (broadcasts and deferred messages).' },
      ]
      nuxt.hook('nitro:config', (nitroConfig) => {
        nitroConfig.experimental ||= {}
        nitroConfig.experimental.tasks = true
        nitroConfig.tasks ||= {}
        nitroConfig.scheduledTasks ||= {}
        for (const task of tasks) {
          nitroConfig.tasks[task.name] = { handler: resolver.resolve(task.handler), description: task.description }
          if (!cron) continue
          const scheduled = nitroConfig.scheduledTasks[cron]
          nitroConfig.scheduledTasks[cron] = [...(Array.isArray(scheduled) ? scheduled : scheduled ? [scheduled] : []), task.name]
        }
      })
      // nitropack 2 never writes the cron expressions to wrangler.json: mirror ours into `triggers.crons`.
      if (cron) {
        nuxt.hook('nitro:init', (nitro) => {
          if (!nitro.options.preset.startsWith('cloudflare')) return
          const wrangler = ((nitro.options.cloudflare ||= {}).wrangler ||= {})
          wrangler.triggers = { ...wrangler.triggers, crons: [...new Set([...(wrangler.triggers?.crons ?? []), cron])] }
        })
      }

      // --- Inbox: the `sms` channel (one account per receive number) ----------------------------------------------
      if (hasNuxtModule('@frigear-nu/inbox', nuxt)) {
        const { extendInbox } = await import('@frigear-nu/inbox/utils')
        extendInbox(nuxt, {
          channels: [{ id: 'sms', label: 'SMS', icon: 'i-lucide-message-square-text', adapter: resolver.resolve('./runtime/server/inbox/channel'), shortenLinks: true }],
        })
        addNitroPlugin(resolver.resolve('./runtime/server/plugins/inbox'))
      }
    }

    // --- Admin pages: Settings → SMS (Providers; Numbers, Phones and Messages with the database) ----------------------
    const pages: SmsPublicConfig['pages'] = {}
    if (hasNuxtModule('@frigear-nu/admin', nuxt) && options.pages?.admin !== false) {
      const { adminRoute } = await import('@frigear-nu/admin/utils')
      const base = resolvePagePath(options.pages?.admin ?? true, adminRoute(nuxt, 'sms'))
      if (base) {
        pages.admin = base
        if (database) {
          pages.numbers = `${base}/numbers`
          pages.phones = `${base}/phones`
          pages.messages = `${base}/messages`
        }
      }
    }
    nuxt.options.runtimeConfig.public.sms = { database, pages }
    addModulePages(MODULE_NAME, resolver, [
      { name: 'sms-admin-providers', path: pages.admin, file: './runtime/app/pages/admin-providers.vue' },
      { name: 'sms-admin-numbers', path: pages.numbers, file: './runtime/app/pages/admin-numbers.vue' },
      { name: 'sms-admin-phones', path: pages.phones, file: './runtime/app/pages/admin-phones.vue' },
      { name: 'sms-admin-messages', path: pages.messages, file: './runtime/app/pages/admin-messages.vue' },
    ])
    if (pages.admin) addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus'), menu: 'admin.nav.settings' })
    addComponentsDir({ path: resolver.resolve('./runtime/app/components') })
    addImports([
      { name: 'useSmsProviderActions', from: resolver.resolve('./runtime/app/composables/useSmsProviderActions') },
      { name: 'useSmsNumberActions', from: resolver.resolve('./runtime/app/composables/useSmsNumberActions') },
      { name: 'useSmsDeviceActions', from: resolver.resolve('./runtime/app/composables/useSmsDeviceActions') },
      { name: 'useSmsBroadcastActions', from: resolver.resolve('./runtime/app/composables/useSmsBroadcastActions') },
    ])
  },
})
