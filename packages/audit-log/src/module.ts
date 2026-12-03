import { addServerImportsDir, createResolver, defineNuxtModule, hasNuxtModule } from '@nuxt/kit'
import {
  addModulePages,
  addModuleRoutes,
  addOptionalMenuSource,
  inlineModuleRuntime,
  isClientOnlyApp,
  registerDatabaseTable,
  registerActionListener,
  registerActions,
  registerLocales,
  registerModule,
  registerTailwindSource,
  resolvePagePath,
  serverModuleDependencies,
} from '@frigear-nu/module-kit/utils'
import { registerAccess } from '@frigear-nu/auth/utils'
import { auditAccess } from './runtime/access'
import { AUDIT_LISTENER, AUDIT_MODULE } from './runtime/utils/kinds'
import type { AuditRecordedContext, AuditRuntimeConfig, ModuleOptions, PublicModuleOptions } from './types'

export type * from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    auditLog?: ModuleOptions
  }

  interface RuntimeConfig {
    auditLog: AuditRuntimeConfig
  }

  interface PublicRuntimeConfig {
    auditLog: PublicModuleOptions
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /**
     * An entry was written (`recordAudit`, `recordSystemAudit`, `recordDownload`): forward it to a log drain or a SIEM.
     * A listener that throws is logged; the request goes on.
     */
    'audit:recorded': (ctx: AuditRecordedContext) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/audit-log'
const DEFAULT_PRUNE_CRON = '45 3 * * *'

// Audit is a cross-cutting concern no existing package owns (inbox's trail is about its threads only), so it is a module
// of its own that every other module may record into.
export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'auditLog' },
  defaults: {
    settings: { pages: {} },
  },
  moduleDependencies: nuxt => ({
    ...serverModuleDependencies(nuxt, { '@nuxthub/core': { version: '>=0.10' } }),
    '@frigear-nu/module-kit': { version: '>=0.0.1' },
    '@frigear-nu/auth': { version: '>=0.0.1' },
    // Actors are users: their names come from the `users` table (`loadUserRefs`).
    '@frigear-nu/users': { version: '>=0.0.1' },
    '@frigear-nu/ui': { version: '>=0.0.1' },
    '@frigear-nu/menu': { version: '>=0.0.1', optional: true },
    // Provides the admin route and shell the staff page lives in.
    '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
  }),
  async setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    const resolver = createResolver(import.meta.url)
    // `audit:pii` (read the log) and `audit-export:pii` (download it), both sensitive (`runtime/access.ts`).
    registerAccess(nuxt, auditAccess, { from: MODULE_NAME })
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))
    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    const settings = options.settings ?? {}

    // --- Where things live -------------------------------------------------------------------
    let adminPath: string | undefined
    if (hasNuxtModule('@frigear-nu/admin')) {
      const { adminRoute } = await import('@frigear-nu/admin/utils')
      adminPath = resolvePagePath(settings.pages?.admin ?? true, adminRoute(nuxt, 'audit-log'))
    }

    const retentionDays = Math.max(0, Math.floor(options.retentionDays ?? 0))
    const existing = nuxt.options.runtimeConfig.auditLog as Partial<AuditRuntimeConfig> | undefined
    nuxt.options.runtimeConfig.auditLog = { retentionDays: retentionDays || existing?.retentionDays || 0 }
    const publicConfig: PublicModuleOptions = { pages: { admin: adminPath } }
    nuxt.options.runtimeConfig.public.auditLog = publicConfig

    // --- Database -------------------------------------------------------------------------
    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/server/db/schema.${dialect}`,
    })

    // --- API routes -----------------------------------------------------------------------
    // Read and export only: the log is append-only, written by `recordAudit` and pruned by the `audit:prune` task.
    addModuleRoutes(resolver, [
      { method: 'get', path: '', file: 'admin/audit.get' },
      { method: 'get', path: 'modules', file: 'admin/modules.get' },
      { method: 'get', path: 'export', file: 'admin/export.get' },
    ], { base: '/api/admin/audit' })

    // A client-only app (`isClientOnlyApp`, e.g. a mobile app) calls a remote API: no server utils.
    if (!isClientOnlyApp(nuxt)) addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    inlineModuleRuntime(nuxt, resolver)

    // --- Recorded actions ---------------------------------------------------------------------
    // Every action a module records (`recordAction` of `@frigear-nu/module-kit`), of every kind, is written to the log
    // before the request answers. The log's own actions: its export and its prune.
    registerActions(nuxt, {
      module: AUDIT_MODULE,
      actions: {
        'audit.exported': { kind: 'download' },
        'audit.pruned': { kind: 'change' },
      },
    })
    if (!isClientOnlyApp(nuxt)) {
      registerActionListener(nuxt, { name: AUDIT_LISTENER, handler: resolver.resolve('./runtime/server/listener'), mode: 'await' })
    }

    // --- Retention --------------------------------------------------------------------------
    // Only with a retention period: the `audit:prune` Nitro task on `retentionCron` (nightly unless set; `false`
    // registers it without a schedule). Without one, every entry is kept.
    const cron = retentionDays ? (options.retentionCron === undefined ? DEFAULT_PRUNE_CRON : options.retentionCron) : false
    if (retentionDays && !isClientOnlyApp(nuxt)) {
      nuxt.hook('nitro:config', (nitroConfig) => {
        nitroConfig.experimental ||= {}
        nitroConfig.experimental.tasks = true
        nitroConfig.tasks ||= {}
        nitroConfig.tasks['audit:prune'] = {
          handler: resolver.resolve('./runtime/server/tasks/prune'),
          description: 'Delete audit log entries older than the retention period.',
        }
        if (cron) {
          nitroConfig.scheduledTasks ||= {}
          const scheduled = nitroConfig.scheduledTasks[cron]
          nitroConfig.scheduledTasks[cron] = [...(Array.isArray(scheduled) ? scheduled : scheduled ? [scheduled] : []), 'audit:prune']
        }
      })
      // nitropack 2 bundles `scheduledTasks` into the worker but never writes the cron expressions to wrangler.json, so
      // Cloudflare would never trigger them: mirror our cron into `triggers.crons` (a deduped union).
      if (cron) {
        nuxt.hook('nitro:init', (nitro) => {
          if (!nitro.options.preset.startsWith('cloudflare')) return
          const wrangler = ((nitro.options.cloudflare ||= {}).wrangler ||= {})
          wrangler.triggers = { ...wrangler.triggers, crons: [...new Set([...(wrangler.triggers?.crons ?? []), cron])] }
        })
      }
    }

    // --- App runtime ----------------------------------------------------------------------
    addModulePages(MODULE_NAME, resolver, [
      { name: 'audit-log-admin', path: adminPath, file: './runtime/app/pages/admin.vue' },
    ])

    // The staff page in the Settings group of the admin sidebar (`admin.nav.settings`).
    if (adminPath) addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus/admin'), menu: 'admin.nav.settings' })

    // "Recent activity" on the admin dashboard: the latest entries, for staff who may read the log (the route checks it
    // too). An item of the `admin` dashboard with @frigear-nu/dashboard, else a widget of the `admin.dashboard` area.
    if (adminPath && hasNuxtModule('@frigear-nu/widget')) {
      const { extendAdminDashboard } = await import('@frigear-nu/admin/utils')
      extendAdminDashboard(nuxt, {
        id: 'audit-log-recent',
        component: resolver.resolve('./runtime/app/widgets/RecentActivity.vue'),
        title: 'Recent activity',
        icon: 'i-lucide-history',
        titleKey: 'audit.admin.recent.title',
        order: 25,
        size: { cols: 2, minCols: 1, maxCols: 4, rows: 2 },
        permission: auditAccess.permissions.pii,
      })
    }
  },
})
