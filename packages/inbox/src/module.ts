import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  addComponentsDir,
  addImports,
  addServerImportsDir,
  addNitroPlugin,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  getNitroVersion,
  hasNuxtModule,
} from '@nuxt/kit'
import {
  addModulePages,
  addModuleRoutes,
  addOptionalMenuSource,
  defineVirtualRegistry,
  inlineModuleRuntime,
  registerDatabaseTable,
  registerSearchIndex,
  registerLocales,
  registerModule,
  registerPreloadProvider,
  registerTailwindSource,
  resolvePagePath,
} from '@frigear-nu/module-kit/utils'
import { addPolicies, registerAccess } from '@frigear-nu/auth/utils'
import { extendNotificationTopics } from '@frigear-nu/notify/utils'
import { inboxAccess } from './runtime/access'
import { INBOX_DASHBOARD, inboxDashboardItems } from './runtime/dashboard'
import { buildInboxEmailDrivers, buildInboxRegistry } from './runtime/utils/registry'
import { CLOUDFLARE_AUTHSERV_IDS } from './runtime/utils/email-inbound'
import type { BuiltInboxRegistry } from './runtime/utils/registry'
import type {
  InboxExtension,
  InboxMessageContext,
  InboxThreadLinkedContext,
  InboxRuntimeConfig,
  InboxThreadAssignedContext,
  InboxThreadStatusContext,
  ModuleOptions,
  PublicModuleOptions,
} from './types'

export type * from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    inbox?: ModuleOptions
  }

  interface PublicRuntimeConfig {
    inbox: PublicModuleOptions
  }

  interface RuntimeConfig {
    inbox: InboxRuntimeConfig
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /** A message came in on a channel (a webhook, the contact form) and was stored. Not for a duplicate delivery. */
    'inbox:message:received': (ctx: InboxMessageContext) => void | Promise<void>
    /** A reply went out through the thread's channel and was stored. Notes fire nothing. */
    'inbox:message:sent': (ctx: InboxMessageContext) => void | Promise<void>
    /** A thread got another assignee (`null`: unassigned); `previous` is the one before. */
    'inbox:thread:assigned': (ctx: InboxThreadAssignedContext) => void | Promise<void>
    /** A thread's status changed: by staff, or a closed thread reopened by a new message. */
    'inbox:thread:status-changed': (ctx: InboxThreadStatusContext) => void | Promise<void>
    /**
     * Another module did something for the thread's person from the thread (an action on the `inbox.thread.actions`
     * slot, such as crew's "Add to crew"). Inbox records it on the thread's audit trail (`linked`) when the actor can
     * read and answer the thread. Modules call it without depending on inbox: nothing listens when inbox is absent.
     */
    'inbox:thread:linked': (ctx: InboxThreadLinkedContext) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/inbox'

type InboxInNuxt = ModuleOptions & { _extensions?: InboxExtension[] }

/** The built-in channels: the contact form, email and the three Meta channels (chats, so they shorten links). */
function builtInExtension(resolve: (path: string) => string): InboxExtension {
  return {
    channels: [
      { id: 'form', label: { da: 'Kontaktformular', en: 'Contact form' }, icon: 'i-lucide-file-text', adapter: resolve('./runtime/channels/form') },
      { id: 'email', label: { da: 'E-mail', en: 'Email' }, icon: 'i-lucide-mail', adapter: resolve('./runtime/channels/email') },
      { id: 'whatsapp', label: 'WhatsApp', icon: 'i-lucide-message-circle', adapter: resolve('./runtime/channels/whatsapp'), shortenLinks: true },
      { id: 'messenger', label: 'Messenger', icon: 'i-lucide-messages-square', adapter: resolve('./runtime/channels/messenger'), shortenLinks: true },
      { id: 'instagram', label: 'Instagram', icon: 'i-lucide-instagram', adapter: resolve('./runtime/channels/instagram'), shortenLinks: true },
    ],
  }
}

/** The built-in inbound email drivers `email.inbound` turns on (the signed JSON webhook is a route of its own). */
function builtInEmailDrivers(inbound: NonNullable<NonNullable<ModuleOptions['email']>['inbound']>, resolve: (path: string) => string): InboxExtension {
  return {
    emailDrivers: [
      ...(inbound.cloudflare ? [{ name: 'cloudflare', driver: resolve('./runtime/email-drivers/cloudflare') }] : []),
      ...(inbound.resend ? [{ name: 'resend', driver: resolve('./runtime/email-drivers/resend') }] : []),
      ...(inbound.gmail ? [{ name: 'gmail', driver: resolve('./runtime/email-drivers/gmail') }] : []),
      ...(inbound.imap ? [{ name: 'imap', driver: resolve('./runtime/email-drivers/imap') }] : []),
    ],
  }
}

/** The inbound email drivers, imported statically, by name. */
function emailDriversTemplate(drivers: Record<string, string>): string {
  const names = Object.keys(drivers)
  const lines = names.map((name, index) => `import driver${index} from ${JSON.stringify(drivers[name])}`)
  lines.push(`export const drivers = {${names.map((name, index) => `${JSON.stringify(name)}: driver${index}`).join(', ')}}`)
  return `${lines.join('\n')}\n`
}

/** The `cloudflare-module` preset's own Worker entry. */
const PRESET_ENTRY = /[\\/]presets[\\/]cloudflare[\\/]runtime[\\/]cloudflare-module(?:\.mjs)?$/

/**
 * The Worker entry of the `cloudflare-module` preset with an `email` handler that waits for the `cloudflare:email` hook:
 * the preset's handler is called with a context whose `waitUntil` also collects the hook's promise, and that promise is
 * awaited, so a `setReject` in the hook reaches Cloudflare. Everything else is the preset's.
 */
function cloudflareEntryTemplate(presetEntry: string): string {
  return `import handler from ${JSON.stringify(presetEntry)}

export default {
  ...handler,
  async email(message, env, context) {
    const pending = []
    handler.email(message, env, {
      waitUntil: (promise) => {
        pending.push(promise)
        context.waitUntil(promise)
      },
      passThroughOnException: () => context.passThroughOnException(),
      get props() { return context.props },
    })
    await Promise.allSettled(pending)
  },
}
`
}

/** The server registry: the channels and their adapters, imported statically. */
function serverRegistryTemplate(registry: BuiltInboxRegistry): string {
  const ids = Object.keys(registry.adapters)
  const lines = ids.map((id, index) => `import adapter${index} from ${JSON.stringify(registry.adapters[id])}`)
  lines.push(`export const channels = ${JSON.stringify(registry.channels)}`)
  lines.push(`export const adapters = {${ids.map((id, index) => `${JSON.stringify(id)}: adapter${index}`).join(', ')}}`)
  return `${lines.join('\n')}\n`
}

export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'inbox' },
  defaults: {
    settings: { pages: {} },
  },
  moduleDependencies: {
    '@nuxthub/core': { version: '>=0.10' },
    '@frigear-nu/module-kit': { version: '>=0.0.1' },
    '@frigear-nu/auth': { version: '>=0.0.1' },
    // Assignees, authors and actors are users: their names come from the `users` table.
    '@frigear-nu/users': { version: '>=0.0.1' },
    '@frigear-nu/notify': { version: '>=0.0.1' },
    '@frigear-nu/ui': { version: '>=0.0.1' },
    '@frigear-nu/menu': { version: '>=0.0.1', optional: true },
    // Renders the `inbox.thread.actions` slot of the thread page, which other modules fill (`extendWidgets`).
    '@frigear-nu/widget': { version: '>=0.0.0' },
    // Provides the admin route and shell the staff pages live in; the page components come from `@frigear-nu/ui`.
    '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
  },
  async setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    const resolver = createResolver(import.meta.url)
    // `inbox:read`, `:reply`, `:assign`, `:hide`, `:manage`, `inbox:pii`, `inbox:channels`,
    // `inbox-audit:pii` and the `inbox` scope (`runtime/access.ts`).
    registerAccess(nuxt, inboxAccess, { from: MODULE_NAME })
    // The record rules of `inbox:read` and `inbox:reply`: mailbox grants, team leads and `hiddenBelow`.
    addPolicies(nuxt, { path: resolver.resolve('./runtime/server/policies') })
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))
    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    const settings = options.settings ?? {}

    // --- Pages ------------------------------------------------------------------------------------------------------
    // Staff pages only, opt-in, and only with Admin (the user side of the inbox comes later).
    let adminPath: string | undefined
    let adminThreadPath: string | undefined
    let adminSettingsPath: string | undefined
    if (hasNuxtModule('@frigear-nu/admin')) {
      const { adminRoute } = await import('@frigear-nu/admin/utils')
      adminPath = resolvePagePath(settings.pages?.admin, adminRoute(nuxt, 'inbox'))
      adminThreadPath = resolvePagePath(settings.pages?.adminThread, adminRoute(nuxt, 'inbox', 'threads', ':id'))
      adminSettingsPath = resolvePagePath(settings.pages?.adminSettings, adminRoute(nuxt, 'inbox', 'settings'))
    }
    // Short links in replies: with `@frigear-nu/short-links`, unless `shortLinks: false`.
    const shortLinks = options.shortLinks !== false && hasNuxtModule('@frigear-nu/short-links')
    const publicConfig: PublicModuleOptions = {
      pages: { admin: adminPath, adminThread: adminThreadPath, adminSettings: adminSettingsPath },
      shortLinks,
      teams: false,
    }
    nuxt.options.runtimeConfig.public.inbox = publicConfig
    // `@frigear-nu/teams` may come after this module in `modules`: known once every module has registered. It gives
    // the mailbox form its team picker (`OwnerSelect`).
    nuxt.hook('modules:done', () => {
      publicConfig.teams = hasNuxtModule('@frigear-nu/teams', nuxt)
    })

    // Server only. The empty strings are there so `NUXT_INBOX_EMAIL_WEBHOOK_SECRET`, `NUXT_INBOX_EMAIL_OUTBOUND`,
    // `NUXT_INBOX_DOMAINS`, `NUXT_INBOX_CLOUDFLARE_AUTHSERV_IDS`, `NUXT_INBOX_RESEND_WEBHOOK_SECRET`,
    // `NUXT_INBOX_RESEND_API_KEY`, `NUXT_INBOX_GMAIL_*`, `NUXT_INBOX_META_APP_SECRET` and
    // `NUXT_INBOX_META_VERIFY_TOKEN` override them at run time; a channel secret declared in `secrets` (empty) is
    // overridden by `NUXT_INBOX_SECRETS_<REF>`, and `NUXT_INBOX_SECRETS` (JSON) adds any.
    const existing = (nuxt.options.runtimeConfig as { inbox?: Partial<InboxRuntimeConfig> }).inbox ?? {}
    // The built-in inbound email drivers: the signed JSON webhook unless turned off, the others when asked for.
    const inbound = { webhook: true, ...options.email?.inbound }
    const resendOptions = typeof inbound.resend === 'object' ? inbound.resend : {}
    const cloudflareOptions = typeof inbound.cloudflare === 'object' ? inbound.cloudflare : {}
    const gmailOptions = typeof inbound.gmail === 'object' ? inbound.gmail : {}
    const imapOptions = typeof inbound.imap === 'object' ? inbound.imap : {}
    const runtime: InboxRuntimeConfig = {
      retention: {
        days: options.retention?.days ?? existing.retention?.days ?? 365,
        mode: options.retention?.mode ?? existing.retention?.mode ?? 'delete',
        batch: options.retention?.batch ?? existing.retention?.batch ?? 500,
        tombstoneDays: options.retention?.tombstoneDays ?? existing.retention?.tombstoneDays ?? 365,
      },
      email: {
        webhookSecret: options.email?.webhookSecret ?? existing.email?.webhookSecret ?? '',
        outbound: options.email?.outbound ?? existing.email?.outbound ?? '',
      },
      cloudflare: { authservIds: cloudflareOptions.authservIds?.join(',') ?? existing.cloudflare?.authservIds ?? CLOUDFLARE_AUTHSERV_IDS.join(',') },
      gmail: {
        clientEmail: gmailOptions.clientEmail ?? existing.gmail?.clientEmail ?? '',
        privateKey: gmailOptions.privateKey ?? existing.gmail?.privateKey ?? '',
        topic: gmailOptions.topic ?? existing.gmail?.topic ?? '',
        audience: gmailOptions.audience ?? existing.gmail?.audience ?? '',
        pushServiceAccount: gmailOptions.pushServiceAccount ?? existing.gmail?.pushServiceAccount ?? '',
        apiBase: gmailOptions.apiBase ?? existing.gmail?.apiBase ?? 'https://gmail.googleapis.com',
      },
      // A comma separated list, so `NUXT_INBOX_DOMAINS` replaces it at run time (read with `inboxDomains()`).
      domains: options.email?.domains?.join(',') ?? existing.domains ?? '',
      resend: {
        webhookSecret: resendOptions.webhookSecret ?? existing.resend?.webhookSecret ?? '',
        apiKey: resendOptions.apiKey ?? existing.resend?.apiKey ?? '',
        apiBase: resendOptions.apiBase ?? existing.resend?.apiBase ?? 'https://api.resend.com',
      },
      meta: {
        appSecret: options.meta?.appSecret ?? existing.meta?.appSecret ?? '',
        verifyToken: options.meta?.verifyToken ?? existing.meta?.verifyToken ?? '',
        apiBase: options.meta?.apiBase ?? existing.meta?.apiBase ?? 'https://graph.facebook.com',
        apiVersion: options.meta?.apiVersion ?? existing.meta?.apiVersion ?? 'v21.0',
        timeoutMs: options.meta?.timeoutMs ?? existing.meta?.timeoutMs ?? 10_000,
      },
      secrets: { ...existing.secrets, ...options.secrets },
      mailboxes: [...(existing.mailboxes ?? []), ...(options.mailboxes ?? [])],
    }
    nuxt.options.runtimeConfig.inbox = runtime

    // --- Channel registry -------------------------------------------------------------------------------------------
    // Built-in channels first, then every module's `extendInbox` (in module order), then the host's own option: a later
    // definition with the same id replaces an earlier one. Read once every module is done; an invalid one fails the build.
    let built: BuiltInboxRegistry | undefined
    const registryOf = (): BuiltInboxRegistry => {
      if (built) return built
      const stash = (nuxt.options as unknown as { inbox?: InboxInNuxt }).inbox?._extensions ?? []
      const { registry, issues } = buildInboxRegistry([
        builtInExtension(path => resolver.resolve(path)),
        ...stash,
        { channels: options.channels },
      ])
      if (issues.length) throw new Error(`[${MODULE_NAME}] Invalid inbox channels:\n- ${issues.join('\n- ')}`)
      built = registry
      return registry
    }
    nuxt.hook('modules:done', () => {
      registryOf()
    })
    defineVirtualRegistry(nuxt, {
      filename: 'inbox/registry.mjs',
      alias: '#inbox/registry',
      collect: registryOf,
      contents: registry => `export const channels = ${JSON.stringify(registry.channels)}\n`,
    })
    defineVirtualRegistry(nuxt, {
      filename: '#inbox/server-registry',
      target: 'server',
      collect: registryOf,
      contents: serverRegistryTemplate,
    })
    // --- Inbound email drivers --------------------------------------------------------------------------------------
    // Built-ins (`email.inbound`), then every module's `extendInbox` `emailDrivers`, then `email.drivers`; a later one
    // with the same name replaces an earlier one. Handlers answer `POST /api/inbox/email/<name>`, setups run in a plugin.
    let builtDrivers: Record<string, string> | undefined
    const emailDriversOf = (): Record<string, string> => {
      if (builtDrivers) return builtDrivers
      const stash = (nuxt.options as unknown as { inbox?: InboxInNuxt }).inbox?._extensions ?? []
      const { drivers, issues } = buildInboxEmailDrivers([
        builtInEmailDrivers(inbound, path => resolver.resolve(path)),
        ...stash,
        { emailDrivers: options.email?.drivers },
      ])
      if (issues.length) throw new Error(`[${MODULE_NAME}] Invalid inbox email drivers:\n- ${issues.join('\n- ')}`)
      builtDrivers = drivers
      return drivers
    }
    nuxt.hook('modules:done', () => {
      emailDriversOf()
    })
    defineVirtualRegistry(nuxt, {
      filename: '#inbox/email-drivers',
      target: 'server',
      collect: emailDriversOf,
      contents: emailDriversTemplate,
    })
    // Where received files go: NuxtHub Blob when the app has it, else they are only named on the message.
    defineVirtualRegistry(nuxt, {
      filename: '#inbox/blob',
      target: 'server',
      collect: () => !!(nuxt.options as unknown as { hub?: { blob?: unknown } }).hub?.blob,
      contents: hasBlob => hasBlob ? `export { blob } from '@nuxthub/blob'\n` : 'export const blob = null\n',
    })
    addNitroPlugin(resolver.resolve('./runtime/server/plugins/email-drivers'))

    const types = JSON.stringify(resolver.resolve('./types'))
    addTypeTemplate({
      filename: 'types/inbox-registry.d.ts',
      getContents: () => `declare module '#inbox/registry' {
  import type { InboxChannelInfo } from ${types}
  export const channels: Record<string, InboxChannelInfo>
}
declare module '#inbox/server-registry' {
  import type { InboxChannelAdapter, InboxChannelInfo } from ${types}
  export const channels: Record<string, InboxChannelInfo>
  export const adapters: Record<string, InboxChannelAdapter>
}
declare module '#inbox/email-drivers' {
  import type { InboxEmailDriver } from ${types}
  export const drivers: Record<string, InboxEmailDriver>
}
declare module '#inbox/blob' {
  export const blob: {
    put(pathname: string, body: Uint8Array, options?: { contentType?: string }): Promise<{ pathname: string }>
    del(pathnames: string | string[]): Promise<void>
  } | null
}
`,
    }, { nitro: true, nuxt: true })

    // --- Database ---------------------------------------------------------------------------------------------------
    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/server/db/schema.${dialect}`,
    })
    // `inbox_threads.searchText`, recomputed by the `search:reindex` task (empty for anonymised threads).
    registerSearchIndex(nuxt, { name: 'inbox_threads', handler: resolver.resolve('./runtime/server/search-index') })

    // --- API routes -------------------------------------------------------------------------------------------------
    addModuleRoutes(resolver, [
      { method: 'get', path: 'summary', file: 'admin/summary.get' },
      { method: 'get', path: 'mailboxes', file: 'admin/mailboxes.get' },
      { method: 'post', path: 'mailboxes', file: 'admin/mailboxes.post' },
      { method: 'get', path: 'mailboxes/:id', file: 'admin/mailbox.get' },
      { method: 'patch', path: 'mailboxes/:id', file: 'admin/mailbox.patch' },
      { method: 'delete', path: 'mailboxes/:id', file: 'admin/mailbox.delete' },
      { method: 'get', path: 'threads', file: 'admin/threads.get' },
      { method: 'get', path: 'threads/:id', file: 'admin/thread.get' },
      { method: 'patch', path: 'threads/:id', file: 'admin/thread.patch' },
      { method: 'get', path: 'threads/:id/assignees', file: 'admin/thread-assignees.get' },
      { method: 'post', path: 'threads/:id/messages', file: 'admin/thread-messages.post' },
      { method: 'post', path: 'threads/:id/notes', file: 'admin/thread-notes.post' },
      { method: 'post', path: 'threads/:id/hide', file: 'admin/thread-hide.post' },
      { method: 'get', path: 'channels', file: 'admin/channels.get' },
      { method: 'post', path: 'channels', file: 'admin/channels.post' },
      { method: 'patch', path: 'channels/:id', file: 'admin/channel.patch' },
      { method: 'delete', path: 'channels/:id', file: 'admin/channel.delete' },
      { method: 'get', path: 'email', file: 'admin/email.get' },
      { method: 'get', path: 'audit', file: 'admin/audit.get' },
      { method: 'get', path: 'contacts/:id/export', file: 'admin/contact-export.get' },
      { method: 'post', path: 'contacts/:id/erase', file: 'admin/contact-erase.post' },
    ], { base: '/api/admin/inbox' })

    // Webhooks are registered at the providers, the documented exception to the `/api/<module>` rule.
    addModuleRoutes(resolver, [
      // The `webhook` inbound email driver (on unless `email.inbound.webhook` is `false`).
      ...(inbound.webhook !== false ? [{ method: 'post' as const, path: 'email', file: 'webhooks/email.post' }] : []),
      { method: 'get', path: 'meta', file: 'webhooks/meta.get' },
      { method: 'post', path: 'meta', file: 'webhooks/meta.post' },
      { method: 'post', path: ':channel', file: 'webhooks/channel.post' },
    ], { base: '/api/inbox/webhooks' })
    // The webhooks of the inbound email drivers with a `handler` (Resend, a host's own).
    addModuleRoutes(resolver, [
      { method: 'post', path: ':driver', file: 'email/driver.post' },
    ], { base: '/api/inbox/email' })

    addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    inlineModuleRuntime(nuxt, resolver)
    // Creates the mailboxes of `inbox.mailboxes` on the first request.
    addNitroPlugin(resolver.resolve('./runtime/server/plugins/seed'))

    // --- Soft integrations ------------------------------------------------------------------------------------------
    // The contact form: submissions of forms connected to a mailbox (a `form` channel account) become threads.
    if (hasNuxtModule('@frigear-nu/forms')) addNitroPlugin(resolver.resolve('./runtime/server/plugins/forms'))
    // Team mailboxes: a team's leads read its mailbox (`isTeamLead` of teams).
    if (hasNuxtModule('@frigear-nu/teams')) addNitroPlugin(resolver.resolve('./runtime/server/plugins/teams'))
    // Short links: a reply sent with `shortenLinks` swaps each link for the inbox's short link of that URL.
    if (shortLinks) addNitroPlugin(resolver.resolve('./runtime/server/plugins/short-links'))
    // The assignee hears about new messages on the channels they chose for `inbox.message` (notify's `notifyUser`).
    extendNotificationTopics(nuxt, [{
      id: 'inbox.message',
      label: { da: 'Nye beskeder i indbakken', en: 'New inbox messages' },
      description: { da: 'Når nogen skriver i en tråd, du er tildelt.', en: 'When someone writes in a thread assigned to you.' },
      defaults: { email: false, sms: false, push: true },
      channels: ['email', 'push'],
    }])
    addNitroPlugin(resolver.resolve('./runtime/server/plugins/notify'))
    // `inbox:thread:linked`: another module's action on a thread goes on the thread's audit trail.
    addNitroPlugin(resolver.resolve('./runtime/server/plugins/links'))

    // --- Tasks ------------------------------------------------------------------------------------------------------
    // `inbox:retention` on `retention.cron` (nightly unless set), and, with their drivers, `inbox:gmail` (watch renewal
    // and catch-up, daily) and `inbox:imap` (the poll, every five minutes). `false` registers a task without a
    // schedule. Like the shifts reminders they merge into `scheduledTasks` and mirror their crons into wrangler.
    const cronOf = (value: string | false | undefined, fallback: string) => value === undefined ? fallback : value
    const tasks: Array<{ name: string, file: string, description: string, cron: string | false }> = [
      { name: 'inbox:retention', file: 'retention', description: 'Delete or anonymise closed inbox threads older than their mailbox keeps them.', cron: cronOf(options.retention?.cron, '30 3 * * *') },
      ...(inbound.gmail ? [{ name: 'inbox:gmail', file: 'gmail', description: 'Renew the Gmail watches of the inbox and take in mail a push notification missed.', cron: cronOf(gmailOptions.cron, '15 4 * * *') }] : []),
      ...(inbound.imap ? [{ name: 'inbox:imap', file: 'imap', description: 'Take in new mail from the IMAP mailboxes of the inbox.', cron: cronOf(imapOptions.cron, '*/5 * * * *') }] : []),
    ]
    nuxt.hook('nitro:config', (nitroConfig) => {
      nitroConfig.experimental ||= {}
      nitroConfig.experimental.tasks = true
      nitroConfig.tasks ||= {}
      for (const task of tasks) {
        nitroConfig.tasks[task.name] = { handler: resolver.resolve(`./runtime/server/tasks/${task.file}`), description: task.description }
        if (!task.cron) continue
        nitroConfig.scheduledTasks ||= {}
        const scheduled = nitroConfig.scheduledTasks[task.cron]
        nitroConfig.scheduledTasks[task.cron] = [...(Array.isArray(scheduled) ? scheduled : scheduled ? [scheduled] : []), task.name]
      }
    })
    // nitropack 2 bundles `scheduledTasks` into the worker but never writes the cron expressions to wrangler.json, so
    // Cloudflare would never trigger them: mirror our crons into `triggers.crons` (a deduped union).
    const crons = tasks.map(task => task.cron).filter((cron): cron is string => !!cron)
    if (crons.length) {
      nuxt.hook('nitro:init', (nitro) => {
        if (!nitro.options.preset.startsWith('cloudflare')) return
        const wrangler = ((nitro.options.cloudflare ||= {}).wrangler ||= {})
        wrangler.triggers = { ...wrangler.triggers, crons: [...new Set([...(wrangler.triggers?.crons ?? []), ...crons])] }
      })
    }
    // Cloudflare Email Routing: Nitro 2's `cloudflare-module` entry runs the `cloudflare:email` hook in `waitUntil` and
    // returns at once, so Cloudflare accepts every email before the driver could reject an unknown recipient. A small
    // entry around the preset's own awaits the hook instead (`setReject` then bounces), and changes nothing else.
    if (inbound.cloudflare && cloudflareOptions.entry !== false && getNitroVersion(nuxt) !== 3) {
      nuxt.hook('nitro:init', (nitro) => {
        if (nitro.options.preset !== 'cloudflare-module' || nitro.options.dev) return
        const entry = nitro.options.entry
        if (!PRESET_ENTRY.test(entry)) {
          console.warn(`[${MODULE_NAME}] The Worker entry is not the cloudflare-module preset's own (${entry}): unknown email recipients are not bounced.`)
          return
        }
        const file = join(nitro.options.buildDir, 'inbox', 'cloudflare-entry.mjs')
        const contents = cloudflareEntryTemplate(entry.endsWith('.mjs') ? entry : `${entry}.mjs`)
        // Written right before the bundle: the build directory is cleaned in between.
        nitro.hooks.hook('rollup:before', async () => {
          await mkdir(dirname(file), { recursive: true })
          await writeFile(file, contents)
        })
        nitro.options.entry = file
      })
    }

    // --- App runtime ------------------------------------------------------------------------------------------------
    addImports([
      { name: 'useInboxTranslate', from: resolver.resolve('./runtime/app/composables/useInboxTranslate') },
      { name: 'useInboxLinks', from: resolver.resolve('./runtime/app/composables/useInboxLinks') },
      { name: 'useInboxMailboxActions', from: resolver.resolve('./runtime/app/composables/useInboxMailboxActions') },
      { name: 'useInboxChannelActions', from: resolver.resolve('./runtime/app/composables/useInboxChannelActions') },
      { name: 'useInboxThreadActions', from: resolver.resolve('./runtime/app/composables/useInboxThreadActions') },
    ])
    addComponentsDir({ path: resolver.resolve('./runtime/app/components') })

    addModulePages(MODULE_NAME, resolver, [
      { name: 'inbox-admin', path: adminPath, file: './runtime/app/pages/admin.vue' },
      { name: 'inbox-admin-thread', path: adminThreadPath, file: './runtime/app/pages/admin-thread.vue' },
      { name: 'inbox-admin-settings', path: adminSettingsPath, file: './runtime/app/pages/admin-settings.vue' },
    ])

    // "Unassigned" and "Assigned to me" (`runtime/dashboard.ts`): on `settings.dashboard`, by default on `crew.home` and
    // the hub's dashboard.
    if (settings.dashboard !== false && adminThreadPath && hasNuxtModule('@frigear-nu/dashboard')) {
      const { extendDashboard, extendHubDashboard } = await import('@frigear-nu/dashboard/utils')
      const dashboardItems = inboxDashboardItems(path => resolver.resolve(path))
      extendDashboard(nuxt, settings.dashboard || INBOX_DASHBOARD, dashboardItems)
      if (settings.dashboard === undefined) extendHubDashboard(nuxt, dashboardItems, { except: INBOX_DASHBOARD })
      // The items' data, loaded together in one request (`GET /api/dashboard/preload`).
      registerPreloadProvider(nuxt, { area: 'dashboard', key: 'inbox:summary', handler: resolver.resolve('./runtime/server/preload/summary') })
    }

    // "Needs attention" on the admin dashboard: threads nobody has picked up, and those assigned to the admin, linking
    // to the thread list filtered to them. For staff with `inbox:manage` (who read every mailbox).
    if (adminPath) {
      const { extendAdminAttention } = await import('@frigear-nu/admin/utils')
      const permission = inboxAccess.permissions.manage
      extendAdminAttention(nuxt, [
        { id: 'inbox.unassigned', label: 'Unassigned inbox messages', labelKey: 'inbox.attention.unassigned', icon: 'i-lucide-inbox', severity: 'warning', permission, handler: resolver.resolve('./runtime/server/attention/unassigned'), order: 10 },
        { id: 'inbox.mine', label: 'Inbox messages assigned to you', labelKey: 'inbox.attention.mine', icon: 'i-lucide-mail', severity: 'info', permission, handler: resolver.resolve('./runtime/server/attention/mine'), order: 50 },
      ])
    }

    addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus'), menu: 'admin.nav' })
  },
})
