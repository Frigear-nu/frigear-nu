import { addImports, addNitroPlugin, addServerImportsDir, createResolver, defineNuxtModule, hasNuxtModule } from '@nuxt/kit'
import {
  addModuleRoutes,
  inlineModuleRuntime,
  isClientOnlyApp,
  registerActionListener,
  registerActions,
  registerDatabaseTable,
  registerLocales,
  registerModule,
  registerTailwindSource,
  serverModuleDependencies,
} from '@frigear-nu/module-kit/utils'
import { registerAccess } from '@frigear-nu/auth/utils'
import { activityAccess } from './runtime/access'
import { activityAdminWidget, activityHubItems } from './runtime/dashboard'
import { ACTIVITY_DEFAULT_RETENTION_DAYS, ACTIVITY_LISTENER, ACTIVITY_MODULE } from './runtime/utils/feed'
import type { ActivityRuntimeConfig, ActivityScopesContext, ModuleOptions } from './types'

export type * from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    activity?: ModuleOptions
  }

  interface RuntimeConfig {
    activity: ActivityRuntimeConfig
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /**
     * Provider: add the scopes a user belongs to (`operation:<id>`, `team:<id>`), as `activityScopeKey`s, to
     * `ctx.scopes`. Teams and operations answer it. A provider that cannot answer adds nothing: fail closed.
     */
    'activity:scopes:resolve': (ctx: ActivityScopesContext) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/activity'
const DEFAULT_PRUNE_CRON = '50 3 * * *'

// The feed is a product surface of its own, not the audit log (compliance, every action, `audit:pii`) and not any one
// module's: it listens to every module's recorded actions and shows the curated ones to the people they concern.
export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'activity' },
  defaults: {
    retentionDays: ACTIVITY_DEFAULT_RETENTION_DAYS,
    widgets: { admin: true, hub: true, user: true },
  },
  moduleDependencies: nuxt => ({
    ...serverModuleDependencies(nuxt, { '@nuxthub/core': { version: '>=0.10' } }),
    '@frigear-nu/module-kit': { version: '>=0.0.1' },
    '@frigear-nu/auth': { version: '>=0.0.1' },
    // Actors are users: their names come from the `users` table (`loadUserRefs`).
    '@frigear-nu/users': { version: '>=0.0.1' },
    '@frigear-nu/ui': { version: '>=0.0.1' },
    // "Recent activity" on the admin dashboard, and "About you" on the hub's.
    '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
    '@frigear-nu/dashboard': { version: '>=0.0.0', optional: true },
  }),
  async setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    const resolver = createResolver(import.meta.url)
    registerAccess(nuxt, activityAccess, { from: MODULE_NAME })
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))
    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))

    const retentionDays = Math.max(0, Math.floor(options.retentionDays ?? ACTIVITY_DEFAULT_RETENTION_DAYS))
    nuxt.options.runtimeConfig.activity = { retentionDays }

    // --- Database -------------------------------------------------------------------------
    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/server/db/schema.${dialect}`,
    })

    // --- API routes -----------------------------------------------------------------------
    addModuleRoutes(resolver, [
      { method: 'get', path: '/api/activity/me', file: 'me/activity.get' },
      { method: 'get', path: '/api/admin/activity', file: 'admin/activity.get' },
      { method: 'post', path: '/api/admin/activity/prune', file: 'admin/activity-prune.post' },
      { method: 'delete', path: '/api/admin/activity/:id', file: 'admin/activity-entry.delete' },
    ], { base: '/api/activity' })

    // What staff do to the feed itself, for the audit log.
    registerActions(nuxt, {
      module: ACTIVITY_MODULE,
      actions: {
        'activity.entry.deleted': { kind: 'change' },
        'activity.pruned': { kind: 'change' },
      },
    })

    if (!isClientOnlyApp(nuxt)) {
      addServerImportsDir(resolver.resolve('./runtime/server/utils'))
      // Stores the feed's actions after the response: for the people they were about, or for their group when shared.
      registerActionListener(nuxt, { name: ACTIVITY_LISTENER, handler: resolver.resolve('./runtime/server/listener'), mode: 'background' })
      // A deleted user's entries go with them (`users:deleted`).
      addNitroPlugin(resolver.resolve('./runtime/server/plugins/users'))
    }
    inlineModuleRuntime(nuxt, resolver)

    // --- App runtime ----------------------------------------------------------------------
    addImports([
      { name: 'useActivityItem', from: resolver.resolve('./runtime/app/composables/useActivityItem') },
      { name: 'useActivityEntryActions', from: resolver.resolve('./runtime/app/composables/useActivityEntryActions') },
    ])

    // --- Retention --------------------------------------------------------------------------
    // The `activity:prune` Nitro task on `retentionCron` (nightly unless set; `false` registers it without a schedule).
    const cron = retentionDays ? (options.retentionCron === undefined ? DEFAULT_PRUNE_CRON : options.retentionCron) : false
    if (retentionDays && !isClientOnlyApp(nuxt)) {
      nuxt.hook('nitro:config', (nitroConfig) => {
        nitroConfig.experimental ||= {}
        nitroConfig.experimental.tasks = true
        nitroConfig.tasks ||= {}
        nitroConfig.tasks['activity:prune'] = {
          handler: resolver.resolve('./runtime/server/tasks/prune'),
          description: 'Delete activity feed entries older than the retention period.',
        }
        if (cron) {
          nitroConfig.scheduledTasks ||= {}
          const scheduled = nitroConfig.scheduledTasks[cron]
          nitroConfig.scheduledTasks[cron] = [...(Array.isArray(scheduled) ? scheduled : scheduled ? [scheduled] : []), 'activity:prune']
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

    // --- Widgets ------------------------------------------------------------------------------
    // "Recent activity" on the admin dashboard, for `activity:admin`.
    if (options.widgets?.admin !== false && hasNuxtModule('@frigear-nu/admin') && hasNuxtModule('@frigear-nu/widget')) {
      const { extendAdminDashboard } = await import('@frigear-nu/admin/utils')
      extendAdminDashboard(nuxt, activityAdminWidget(path => resolver.resolve(path)))
    }
    // The "Activity" tab of a user's staff page (`admin.users` of @frigear-nu/users), for `activity:admin`.
    if (options.widgets?.user !== false && hasNuxtModule('@frigear-nu/admin') && hasNuxtModule('@frigear-nu/widget')) {
      const { extendTabs } = await import('@frigear-nu/widget/utils')
      extendTabs(nuxt, 'admin.users', {
        id: 'activity',
        component: resolver.resolve('./runtime/app/tabs/UserActivity.vue'),
        order: 80,
        label: 'Activity',
        labelKey: 'activity.user.tab',
        icon: 'i-lucide-activity',
        permission: activityAccess.permissions.admin,
      })
    }
    // "About you" on the hub's dashboard, when there is a hub: what was done to each user, hidden while it is empty.
    if (options.widgets?.hub !== false && hasNuxtModule('@frigear-nu/dashboard')) {
      const { extendHubDashboard } = await import('@frigear-nu/dashboard/utils')
      extendHubDashboard(nuxt, activityHubItems(path => resolver.resolve(path)))
    }
  },
})
