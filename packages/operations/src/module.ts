import {
  addComponentsDir,
  addImports,
  addNitroPlugin,
  addServerImportsDir,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
} from '@nuxt/kit'
import type { Resolver } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import {
  registerDatabaseTable,
  registerSearchIndex,
  registerModule,
  registerLocales,
  registerPreloadProvider,
  registerTailwindSource,
  resolvePagePath,
  addModulePages,
  addOptionalMenuSource,
  inlineModuleRuntime,
  addModuleRoutes,
  isClientOnlyApp,
  serverModuleDependencies,
} from '@frigear-nu/module-kit/utils'
import { addPolicies, extendGrants, registerAccess } from '@frigear-nu/auth/utils'
import { operationWristbandsAccess, operationsAccess } from './runtime/access'
import { OPERATIONS_DASHBOARD, operationsDashboardItems, operationsWristbandDashboardItems } from './runtime/dashboard'
import { defineMapFeatureKind, extendMaps } from '@frigear-nu/maps/utils'
import { OPERATIONS_CONTAINER_KIND, OPERATIONS_STATION_KIND } from './runtime/utils/venue'
import type {
  ModuleOptions,
  OperationCreatedContext,
  OperationsParticipantsContext,
  OperationsParticipationContext,
  OperationStatusChangedContext,
  OperationUpdatedContext,
  OperationWristbandsIdentitiesContext,
  PublicModuleOptions,
} from './types'

export type * from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    operations?: ModuleOptions
  }

  interface PublicRuntimeConfig {
    operations: PublicModuleOptions
  }

  interface RuntimeConfig {
    operations: {
      /**
       * `NUXT_OPERATIONS_WRISTBANDS_KEY`: the secret wristband numbers and NFC UIDs are encrypted and hashed with (at
       * least 32 characters). Empty (the default) derives one from `NUXT_APP_SECRET`. Changing it makes the stored
       * bands unreadable.
       */
      wristbandsKey: string
    }
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /** An operation was created (always in `planning`). */
    'operations:created': (ctx: OperationCreatedContext) => void | Promise<void>
    /** An operation's fields were edited (not its status: see `operations:status-changed`). `previous` is the state before. */
    'operations:updated': (ctx: OperationUpdatedContext) => void | Promise<void>
    /** An operation moved along its life cycle (`planning -> active -> wrapped_up -> archived`). */
    'operations:status-changed': (ctx: OperationStatusChangedContext) => void | Promise<void>
    /** Provider: add the operations a user takes part in (crew answers it). Operations stores no participants itself. */
    'operations:participation:resolve': (ctx: OperationsParticipationContext) => void | Promise<void>
    /** Provider: add the users who take part in any of `operationIds` (crew answers it), for the `operation` grant. */
    'operations:participants:resolve': (ctx: OperationsParticipantsContext) => void | Promise<void>
    /**
     * The wristband CSV import is about to match its rows (once per check or commit): push the app's identity columns
     * (`OperationWristbandIdentity`); their conditions join the import's one users query. Never query here.
     */
    'operations:wristbands:identities': (ctx: OperationWristbandsIdentitiesContext) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/operations'

export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'operations' },
  defaults: {
    settings: { pages: {} },
  },
  moduleDependencies: nuxt => ({
    ...serverModuleDependencies(nuxt, { '@nuxthub/core': { version: '>=0.10' } }),
    '@frigear-nu/module-kit': { version: '>=0.0.1' },
    '@frigear-nu/auth': { version: '>=0.0.1' },
    '@frigear-nu/ui': { version: '>=0.0.1' },
    '@frigear-nu/menu': { version: '>=0.0.1', optional: true },
    '@frigear-nu/widget': { version: '>=0.0.0', optional: true },
    // Items on the `crew.home` dashboard.
    '@frigear-nu/dashboard': { version: '>=0.0.0', optional: true },
    // Provides the admin route and shell the admin pages live in; the page components come from `@frigear-nu/ui`.
    '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
    // An operation may name an event (`eventId`): the id is validated when events is installed.
    '@frigear-nu/events': { version: '>=0.0.1', optional: true },
    // The location picker and the venue layout editor, their schemas and the underlay images (NuxtHub Blob).
    '@frigear-nu/maps': { version: '>=0.0.0' },
    // Wristbands link people (users) to the bands they wear at an operation: on only when users is installed.
    '@frigear-nu/users': { version: '>=0.0.1', optional: true },
  }),
  async setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    const resolver = createResolver(import.meta.url)
    // The `operations:manage` and `operations:read` permissions and the `operations` scope (`runtime/access.ts`).
    registerAccess(nuxt, operationsAccess, { from: MODULE_NAME })
    // The record rule of `operations:read`: public, or taking part, or staff.
    addPolicies(nuxt, { path: resolver.resolve('./runtime/server/policies') })
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))

    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    const settings = options.settings ?? {}

    // The public page is on unless `pages.public` is `false`; the admin pages are opt-in and need `@frigear-nu/admin`.
    const publicPath = resolvePagePath(settings.pages?.public ?? true, '/operations/:slug')
    // Imported only when Admin is installed: it is an optional module, and a host without it must still load this one.
    let adminPath: string | undefined
    let adminOperationPath: string | undefined
    if (hasNuxtModule('@frigear-nu/admin')) {
      const { adminRoute } = await import('@frigear-nu/admin/utils')
      adminPath = resolvePagePath(settings.pages?.admin, adminRoute(nuxt, 'operations'))
      adminOperationPath = resolvePagePath(settings.pages?.adminOperation, adminRoute(nuxt, 'operations', ':id'))
    }

    nuxt.options.runtimeConfig.public.operations = {
      pages: { public: publicPath, admin: adminPath, adminOperation: adminOperationPath },
      events: hasNuxtModule('@frigear-nu/events'),
    }

    // --- Database -------------------------------------------------------------------------
    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/server/db/schema.${dialect}`,
    })
    // `operations.searchText`, recomputed by the `search:reindex` task.
    registerSearchIndex(nuxt, { name: 'operations', handler: resolver.resolve('./runtime/server/search-index') })

    // --- API routes -----------------------------------------------------------------------
    // The static segment `me` wins over `:slug` in h3's radix router, whatever the registration order.
    addModuleRoutes(resolver, [
      { method: 'get', path: '', file: 'public/operations.get' },
      { method: 'get', path: 'me', file: 'me/operations.get' },
      { method: 'get', path: ':slug', file: 'public/operation.get' },
      { method: 'get', path: ':slug/venue-layout', file: 'public/venue-layout.get' },
      { method: 'get', path: ':slug/venue-layout/underlay', file: 'public/venue-underlay.get' },
    ], { base: '/api/operations' })

    addModuleRoutes(resolver, [
      { method: 'get', path: '', file: 'admin/operations.get' },
      { method: 'post', path: '', file: 'admin/operations.post' },
      { method: 'get', path: ':id', file: 'admin/operation.get' },
      { method: 'patch', path: ':id', file: 'admin/operation.patch' },
      { method: 'delete', path: ':id', file: 'admin/operation.delete' },
      { method: 'post', path: ':id/status', file: 'admin/operation-status.post' },
      { method: 'get', path: ':id/venue-layout', file: 'admin/venue-layout.get' },
      { method: 'put', path: ':id/venue-layout', file: 'admin/venue-layout.put' },
      { method: 'post', path: ':id/venue-layout/underlay', file: 'admin/venue-underlay.post' },
      { method: 'put', path: ':id/venue-layout/placement', file: 'admin/venue-placement.put' },
    ], { base: '/api/admin/operations' })

    inlineModuleRuntime(nuxt, resolver)
    // A client-only app (`isClientOnlyApp`, e.g. a mobile app) calls a remote API: no server utils.
    if (!isClientOnlyApp(nuxt)) addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    // The `operation` grant kind (`@frigear-nu/auth`): the users who take part in the operation, answered by the
    // `operations:participation:resolve` and `operations:participants:resolve` hooks.
    extendGrants(nuxt, {
      kind: 'operation',
      label: 'Operation',
      labelKey: 'operations.grants.operation',
      icon: 'i-lucide-tent',
      server: resolver.resolve('./runtime/server/grants/operation'),
      field: resolver.resolve('./runtime/app/grants/OperationGrantField.vue'),
      defaults: { operationId: '' },
      order: 30,
    })

    // --- App runtime ----------------------------------------------------------------------
    addImports([
      { name: 'useOperationLinks', from: resolver.resolve('./runtime/app/composables/useOperationLinks') },
      { name: 'useOperationActions', from: resolver.resolve('./runtime/app/composables/useOperationActions') },
      { name: 'useOperationsTranslate', from: resolver.resolve('./runtime/app/composables/useOperationsTranslate') },
    ])
    addComponentsDir({ path: resolver.resolve('./runtime/app/components') })

    addModulePages(MODULE_NAME, resolver, [
      { name: 'operations-detail', path: publicPath, file: './runtime/app/pages/operation.vue' },
      { name: 'operations-admin', path: adminPath, file: './runtime/app/pages/admin.vue' },
      { name: 'operations-admin-operation', path: adminOperationPath, file: './runtime/app/pages/admin-operation.vue' },
    ])

    // Owns the `admin.operations` tab area of the admin operation page (modules add tabs with
    // `extendTabs(nuxt, 'admin.operations', ...)`) when @frigear-nu/widget is installed. Each tab component receives
    // the `operation` and may emit `refresh`.
    if (adminOperationPath && hasNuxtModule('@frigear-nu/widget')) {
      const { extendTabs } = await import('@frigear-nu/widget/utils')
      extendTabs(nuxt, 'admin.operations', [
        { id: 'details', component: resolver.resolve('./runtime/app/tabs/Details.vue'), order: 0, label: 'Details', labelKey: 'operations.admin.tabs.details', icon: 'i-lucide-file-text' },
        { id: 'venue', component: resolver.resolve('./runtime/app/tabs/VenueLayout.vue'), order: 5, label: 'Venue layout', labelKey: 'operations.admin.tabs.venue', icon: 'i-lucide-map', permission: operationsAccess.permissions.manage },
      ])
    }

    // The feature kinds of a venue layout: stations and containers. Registered here, not on `modules:done`: maps reads
    // the registry once every module is done.
    extendMaps(nuxt, {
      kinds: [
        defineMapFeatureKind({
          id: OPERATIONS_STATION_KIND,
          label: { da: 'Station', en: 'Station' },
          icon: 'i-lucide-beer',
          geometry: ['Point', 'Polygon'],
          color: 'primary',
          properties: resolver.resolve('./runtime/maps/station'),
        }),
        defineMapFeatureKind({
          id: OPERATIONS_CONTAINER_KIND,
          label: { da: 'Container', en: 'Container' },
          icon: 'i-lucide-container',
          geometry: ['Point', 'Polygon'],
          color: 'neutral',
          properties: resolver.resolve('./runtime/maps/container'),
        }),
      ],
    })

    // Dashboard: this module's items on `crew.home` (`runtime/dashboard.ts`), and on the hub's dashboard when there is a hub.
    if (hasNuxtModule('@frigear-nu/dashboard')) {
      const { extendDashboard, extendHubDashboard } = await import('@frigear-nu/dashboard/utils')
      const dashboardItems = operationsDashboardItems(path => resolver.resolve(path))
      extendDashboard(nuxt, OPERATIONS_DASHBOARD, dashboardItems)
      extendHubDashboard(nuxt, dashboardItems, { except: OPERATIONS_DASHBOARD })
      // The items' data, loaded together in one request (`GET /api/dashboard/preload`).
      registerPreloadProvider(nuxt, { area: 'dashboard', key: 'operations:dashboard:upcoming', handler: resolver.resolve('./runtime/server/preload/my-operations') })
    }

    // --- Wristbands (with `@frigear-nu/users`) -----------------------------------------------------------------------
    if (hasNuxtModule('@frigear-nu/users')) await setupWristbands(nuxt, resolver, { adminOperationPath })

    addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus'), menu: 'account' })
  },
})

/**
 * The wristbands of an operation: the `operation_wristbands` table, the staff routes and tab, the user page tab, the
 * caller's own bands and the "My wristband" dashboard item. People are users, so all of it needs `@frigear-nu/users`.
 */
async function setupWristbands(nuxt: Nuxt, resolver: Resolver, options: { adminOperationPath?: string }) {
  const wristbandsPii = operationWristbandsAccess.permissions.pii
  // `operation-wristbands:pii` (staff), the implicit `operation-wristbands:me` and `operation-wristbands:register`, and
  // the `wristbands` scope (`runtime/access.ts`).
  registerAccess(nuxt, operationWristbandsAccess, { from: MODULE_NAME })
  // The key the numbers and NFC UIDs are encrypted with (`NUXT_OPERATIONS_WRISTBANDS_KEY`); empty derives one from
  // `NUXT_APP_SECRET`. A value set in the app's config wins.
  const runtime = nuxt.options.runtimeConfig as unknown as Record<string, unknown>
  runtime.operations = { wristbandsKey: '', ...(runtime.operations as Record<string, unknown> | undefined) }
  registerDatabaseTable(nuxt, {
    resolver,
    schema: dialect => `./runtime/server/db/wristbands.${dialect}`,
  })

  addModuleRoutes(resolver, [
    { method: 'get', path: 'me/wristbands', file: 'me/wristbands.get' },
    { method: 'post', path: 'me/wristbands', file: 'me/wristbands.post' },
    { method: 'get', path: 'me/wristbands/register', file: 'me/wristbands-register.get' },
  ], { base: '/api/operations' })
  addModuleRoutes(resolver, [
    // Static, so it wins over `:id` (`GET /api/admin/operations/:id`).
    { method: 'get', path: 'wristband-operations', file: 'admin/wristbands/operations.get' },
    { method: 'get', path: ':id/wristbands', file: 'admin/wristbands/list.get' },
    { method: 'post', path: ':id/wristbands', file: 'admin/wristbands/create.post' },
    { method: 'post', path: ':id/wristbands/import', file: 'admin/wristbands/import.post' },
    { method: 'post', path: ':id/wristbands/lookup', file: 'admin/wristbands/lookup.post' },
    { method: 'get', path: ':id/wristbands/people', file: 'admin/wristbands/people.get' },
    { method: 'patch', path: ':id/wristbands/:wristbandId', file: 'admin/wristbands/update.patch' },
    { method: 'delete', path: ':id/wristbands/:wristbandId', file: 'admin/wristbands/delete.delete' },
    { method: 'post', path: ':id/wristbands/:wristbandId/revoke', file: 'admin/wristbands/revoke.post' },
  ], { base: '/api/admin/operations' })

  if (!isClientOnlyApp(nuxt)) {
    addServerImportsDir(resolver.resolve('./runtime/server/wristbands'))
    // A deleted user's bands go with them (`users:deleted`).
    addNitroPlugin(resolver.resolve('./runtime/server/plugins/wristbands-users'))
  }

  addImports([
    { name: 'useOperationWristbandActions', from: resolver.resolve('./runtime/app/composables/useOperationWristbandActions') },
  ])

  // The "Wristbands" tab of the operation page, next to the ones other modules add.
  if (options.adminOperationPath && hasNuxtModule('@frigear-nu/widget')) {
    const { extendTabs } = await import('@frigear-nu/widget/utils')
    extendTabs(nuxt, 'admin.operations', {
      id: 'wristbands',
      component: resolver.resolve('./runtime/app/tabs/Wristbands.vue'),
      order: 40,
      label: 'Wristbands',
      labelKey: 'operations.wristbands.tab',
      icon: 'i-lucide-ticket',
      permission: wristbandsPii,
    })
  }

  // Every band of a person across operations: a route and a tab on the admin user page of `@frigear-nu/users`.
  const { extendUsersAdmin } = await import('@frigear-nu/users/utils')
  await extendUsersAdmin(nuxt, {
    routes: [{ method: 'get', path: 'wristbands', handler: resolver.resolve('./runtime/server/routes/admin/wristbands/user.get') }],
    tab: {
      id: 'operations-wristbands',
      component: resolver.resolve('./runtime/app/tabs/UserWristbands.vue'),
      order: 40,
      label: 'Wristbands',
      labelKey: 'operations.wristbands.tab',
      icon: 'i-lucide-ticket',
      permission: wristbandsPii,
    },
  })

  // "My wristband" on `crew.home` and the hub's dashboard, shown only to people who wear one.
  if (hasNuxtModule('@frigear-nu/dashboard')) {
    const { extendDashboard, extendHubDashboard } = await import('@frigear-nu/dashboard/utils')
    const dashboardItems = operationsWristbandDashboardItems(path => resolver.resolve(path))
    extendDashboard(nuxt, OPERATIONS_DASHBOARD, dashboardItems)
    extendHubDashboard(nuxt, dashboardItems, { except: OPERATIONS_DASHBOARD })
    // The items' data, loaded together in one request (`GET /api/dashboard/preload`).
    registerPreloadProvider(nuxt, { area: 'dashboard', key: 'operations:dashboard:wristbands', handler: resolver.resolve('./runtime/server/preload/my-wristbands') })
  }
}
