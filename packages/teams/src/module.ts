import {
  addComponentsDir,
  addImports,
  addServerImportsDir,
  addNitroPlugin,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
} from '@nuxt/kit'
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
  defineVirtualRegistry,
  isClientOnlyApp,
  serverModuleDependencies,
} from '@frigear-nu/module-kit/utils'
import { addPolicies, extendGrants, registerAccess } from '@frigear-nu/auth/utils'
import { teamsAccess } from './runtime/access'
import { mergeTeamLadders, teamLadderIssues } from './runtime/utils/ladders'
import { PROJECTS_LIST_ROUTE_NAME, PROJECTS_PROJECT_ROUTE_NAME, projectPublicPages, teamPublicSections, teamSectionListRouteName, teamSectionTeamRouteName } from './runtime/utils/sections'
import { TEAMS_DASHBOARD, teamsDashboardItems } from './runtime/dashboard'
import type {
  ModuleOptions,
  PublicModuleOptions,
  TeamMemberContext,
  TeamMemberRoleChangedContext,
  TeamsMembersCandidatesContext,
  TeamsOwnerResolveContext,
  TeamsOwnerSearchContext,
  TeamsPublicMembersContext,
  TeamsRolesResolveContext,
} from './types'

export type * from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    teams?: ModuleOptions
  }

  interface PublicRuntimeConfig {
    teams: PublicModuleOptions
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /** A member was added to a team (an explicit membership). */
    'teams:member:added': (ctx: TeamMemberContext) => void | Promise<void>
    /** An explicit membership was removed. */
    'teams:member:removed': (ctx: TeamMemberContext) => void | Promise<void>
    /** A member's role changed (`from` and `to` are role keys of the team kind's ladder). */
    'teams:member:role-changed': (ctx: TeamMemberRoleChangedContext) => void | Promise<void>
    /** Push mapped grants for mapping sources teams does not know (teams answers `plan` rules itself with subscriptions). */
    'teams:roles:resolve': (ctx: TeamsRolesResolveContext) => void | Promise<void>
    /** Add users who may hold a mapped role on a team, for `GET /api/teams/:id/members?include=mapped`. */
    'teams:members:candidates': (ctx: TeamsMembersCandidatesContext) => void | Promise<void>
    /**
     * Provider: label an owner and say whether it exists. Teams answers `team` and `operation`; an app adds its own
     * owner types here. Other modules that store `ownerType` / `ownerId` validate their owners through it.
     */
    'teams:owner:resolve': (ctx: TeamsOwnerResolveContext) => void | Promise<void>
    /**
     * Provider: find owners of `ctx.type` by name for the owner picker (`OwnerSelect`, `GET /api/admin/teams/owners`).
     * The listener that knows the type sets `searchable` and pushes at most `limit` results. Teams answers `team` and
     * `operation`; an app adds its own owner types here.
     */
    'teams:owner:search': (ctx: TeamsOwnerSearchContext) => void | Promise<void>
    /**
     * The members of a public team or project page, once per response with the whole batch: `users[i]` is the loaded
     * user ref of `members[i]` (with the fields `users:dto` adds). Edit the members in place, e.g. `avatar = null` to
     * hide a photo. Never query here.
     */
    'teams:public:members': (ctx: TeamsPublicMembersContext) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/teams'

export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'teams' },
  defaults: {
    imageUpload: false,
    seed: { enabled: false, teams: [] },
    settings: { pages: {} },
  },
  moduleDependencies: nuxt => ({
    // Uploaded team images are stored in NuxtHub Blob: it is turned on only with `imageUpload`.
    ...serverModuleDependencies(nuxt, { '@nuxthub/core': nuxt.options.teams?.imageUpload === true ? { version: '>=0.10', defaults: { blob: true } } : { version: '>=0.10' } }),
    '@frigear-nu/module-kit': { version: '>=0.0.1' },
    '@frigear-nu/auth': { version: '>=0.0.1' },
    // Members are users: the members list and the user lookup read the `users` table.
    '@frigear-nu/users': { version: '>=0.0.1' },
    '@frigear-nu/ui': { version: '>=0.0.1' },
    '@frigear-nu/menu': { version: '>=0.0.1', optional: true },
    '@frigear-nu/widget': { version: '>=0.0.0', optional: true },
    // Items on the `crew.home` dashboard.
    '@frigear-nu/dashboard': { version: '>=0.0.0', optional: true },
    // Provides the admin route and shell the admin pages live in; the page components come from `@frigear-nu/ui`.
    '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
  }),
  async setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    const resolver = createResolver(import.meta.url)
    // `teams:read`, `teams:lead`, `teams:manage`, `teams:pii` and the `teams` scope (`runtime/access.ts`).
    registerAccess(nuxt, teamsAccess, { from: MODULE_NAME })
    // The record rules of `teams:read` (members and staff) and `teams:lead` (the ladder's lead roles).
    addPolicies(nuxt, { path: resolver.resolve('./runtime/server/policies') })
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))
    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    const settings = options.settings ?? {}

    // The built-in ladders: the generic `default` ladder, and the option's kinds over it (a kind there replaces the default).
    const ladders = mergeTeamLadders(options.ladders)
    for (const [kind, ladder] of Object.entries(ladders)) {
      const issues = teamLadderIssues(ladder)
      if (issues.length) throw new Error(`[teams] the ladder "${kind}" is invalid: ${issues.join(' ')}`)
    }
    const imageUpload = options.imageUpload === true
    const seedTeams = options.seed?.teams ?? []
    const seedProjects = options.seed?.projects ?? []
    const runtime = nuxt.options.runtimeConfig as unknown as Record<string, unknown>
    runtime.teams = {
      ...(runtime.teams as Record<string, unknown> | undefined),
      ladders,
      maxImageBytes: options.maxImageBytes ?? 0,
      // `enabled` is overridable at runtime (`NUXT_TEAMS_SEED_ENABLED=true`); the teams are fixed at build time.
      seed: { enabled: options.seed?.enabled ?? false, teams: seedTeams, projects: seedProjects },
    }

    // The public pages, one list and one team page per section the ladders name (`teams` for every kind without one),
    // and the project pages (`/projects`, `/projects/:slug`), unless `pages.public` is `false`.
    const sections = teamPublicSections(ladders, settings.pages?.public ?? true)
    const projectPages = projectPublicPages(settings.pages?.public ?? true)

    // The admin pages are opt-in and need `@frigear-nu/admin`.
    // `@frigear-nu/admin` is optional: its helper is only loaded when it is installed.
    let adminPath: string | undefined
    let adminTeamPath: string | undefined
    let adminProjectsPath: string | undefined
    let adminProjectPath: string | undefined
    if (hasNuxtModule('@frigear-nu/admin')) {
      const { adminRoute } = await import('@frigear-nu/admin/utils')
      adminPath = resolvePagePath(settings.pages?.admin, adminRoute(nuxt, 'teams'))
      adminTeamPath = resolvePagePath(settings.pages?.adminTeam, adminRoute(nuxt, 'teams', ':id'))
      adminProjectsPath = resolvePagePath(settings.pages?.adminProjects, adminRoute(nuxt, 'projects'))
      adminProjectPath = resolvePagePath(settings.pages?.adminProject, adminRoute(nuxt, 'projects', ':id'))
    }
    const publicConfig = {
      pages: { admin: adminPath, adminTeam: adminTeamPath, adminProjects: adminProjectsPath, adminProject: adminProjectPath },
      sections,
      projects: projectPages,
      imageUpload,
      // What the page editor checks before uploading (the server checks `teams.maxImageBytes` again): 2 MB by default.
      maxImageBytes: options.maxImageBytes || 2 * 1024 * 1024,
      forms: false,
      roles: false,
      plans: false,
    }
    nuxt.options.runtimeConfig.public.teams = publicConfig
    // `@frigear-nu/forms`, `@frigear-nu/authorization` and `@frigear-nu/subscriptions` may come after this module in
    // `modules`: known once every module has registered. The last two give the mapping rule form its pickers.
    nuxt.hook('modules:done', () => {
      publicConfig.forms = hasNuxtModule('@frigear-nu/forms', nuxt)
      publicConfig.roles = hasNuxtModule('@frigear-nu/authorization', nuxt)
      publicConfig.plans = hasNuxtModule('@frigear-nu/subscriptions', nuxt)
    })

    // --- Database -------------------------------------------------------------------------
    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/server/db/schema.${dialect}`,
    })
    // `teams.searchText` and `projects.searchText`, recomputed by the `search:reindex` task.
    registerSearchIndex(nuxt, { name: 'teams', handler: resolver.resolve('./runtime/server/search-index') })
    registerSearchIndex(nuxt, { name: 'projects', handler: resolver.resolve('./runtime/server/search-index-projects') })

    // --- API routes -----------------------------------------------------------------------
    // Static segments (`me`, `public`, `images`, `mappings`, `ladders`, `users`, `owners`) win over `:id` in h3's radix
    // router; the first three are reserved slugs (`RESERVED_TEAM_SLUGS`).
    addModuleRoutes(resolver, [
      { method: 'get', path: 'me', file: 'me/teams.get' },
      { method: 'put', path: 'me/:teamId/visibility', file: 'me/visibility.put' },
      // The public pages' reads: no `authorize`, anonymous callers welcome.
      { method: 'get', path: 'public', file: 'public/teams.get' },
      { method: 'get', path: 'public/:slug', file: 'public/team.get' },
      ...(imageUpload ? [{ method: 'get' as const, path: 'images/:teamId/:file', file: 'image.get' }] : []),
      { method: 'get', path: ':id', file: 'team.get' },
      { method: 'get', path: ':id/members', file: 'members.get' },
    ], { base: '/api/teams' })

    addModuleRoutes(resolver, [
      { method: 'get', path: '', file: 'admin/teams.get' },
      { method: 'post', path: '', file: 'admin/teams.post' },
      { method: 'get', path: 'mappings', file: 'admin/mappings.get' },
      { method: 'post', path: 'mappings', file: 'admin/mappings.post' },
      { method: 'patch', path: 'mappings/:id', file: 'admin/mapping.patch' },
      { method: 'delete', path: 'mappings/:id', file: 'admin/mapping.delete' },
      { method: 'get', path: 'ladders', file: 'admin/ladders.get' },
      { method: 'get', path: 'ladders/:kind', file: 'admin/ladder.get' },
      { method: 'put', path: 'ladders/:kind', file: 'admin/ladder.put' },
      { method: 'get', path: 'users', file: 'admin/users.get' },
      { method: 'get', path: 'owners', file: 'admin/owners.get' },
      { method: 'get', path: ':id', file: 'admin/team.get' },
      { method: 'patch', path: ':id', file: 'admin/team.patch' },
      { method: 'delete', path: ':id', file: 'admin/team.delete' },
      ...(imageUpload
        ? [
            { method: 'put' as const, path: ':id/image', file: 'admin/image.put' },
            { method: 'delete' as const, path: ':id/image', file: 'admin/image.delete' },
          ]
        : []),
      { method: 'post', path: ':id/members', file: 'admin/member.post' },
      { method: 'patch', path: ':id/members/:userId', file: 'admin/member.patch' },
      { method: 'delete', path: ':id/members/:userId', file: 'admin/member.delete' },
      // Read-only: the links are managed on the project.
      { method: 'get', path: ':id/projects', file: 'admin/team-projects.get' },
    ], { base: '/api/admin/teams' })

    // Projects: their own records, next to teams (`projects`, `project_members`, `project_teams`). Static segments
    // (`public`, `images`) win over `:slug`/`:id`; both are reserved slugs.
    addModuleRoutes(resolver, [
      { method: 'get', path: 'public', file: 'projects/public-projects.get' },
      { method: 'get', path: 'public/:slug', file: 'projects/public-project.get' },
      ...(imageUpload ? [{ method: 'get' as const, path: 'images/:projectId/:file', file: 'projects/image.get' }] : []),
    ], { base: '/api/projects' })

    addModuleRoutes(resolver, [
      { method: 'get', path: '', file: 'admin/projects/projects.get' },
      { method: 'post', path: '', file: 'admin/projects/projects.post' },
      { method: 'get', path: ':id', file: 'admin/projects/project.get' },
      { method: 'patch', path: ':id', file: 'admin/projects/project.patch' },
      { method: 'delete', path: ':id', file: 'admin/projects/project.delete' },
      ...(imageUpload
        ? [
            { method: 'put' as const, path: ':id/image', file: 'admin/projects/image.put' },
            { method: 'delete' as const, path: ':id/image', file: 'admin/projects/image.delete' },
            { method: 'post' as const, path: ':id/content-images', file: 'admin/projects/content-image.post' },
          ]
        : []),
      { method: 'get', path: ':id/members', file: 'admin/projects/members.get' },
      { method: 'post', path: ':id/members', file: 'admin/projects/member.post' },
      { method: 'patch', path: ':id/members/:memberId', file: 'admin/projects/member.patch' },
      { method: 'delete', path: ':id/members/:memberId', file: 'admin/projects/member.delete' },
      { method: 'get', path: ':id/teams', file: 'admin/projects/teams.get' },
      { method: 'post', path: ':id/teams', file: 'admin/projects/teams.post' },
      { method: 'patch', path: ':id/teams/:linkId', file: 'admin/projects/team.patch' },
      { method: 'delete', path: ':id/teams/:linkId', file: 'admin/projects/team.delete' },
    ], { base: '/api/admin/projects' })

    inlineModuleRuntime(nuxt, resolver)
    // A client-only app (`isClientOnlyApp`, e.g. a mobile app) calls a remote API: no server utils or plugins.
    const server = !isClientOnlyApp(nuxt)
    if (server) {
      addServerImportsDir(resolver.resolve('./runtime/server/utils'))
      // Answers `teams:owner:resolve` and `teams:owner:search` for `team`, and for `operation` when the operations table is there.
      addNitroPlugin(resolver.resolve('./runtime/server/plugins/owners'))
    }
    // The `team` grant kind (`@frigear-nu/auth`): the users holding a minimum role on one team.
    extendGrants(nuxt, {
      kind: 'team',
      label: 'Team',
      labelKey: 'teams.grants.team',
      icon: 'i-lucide-users',
      server: resolver.resolve('./runtime/server/grants/team'),
      field: resolver.resolve('./runtime/app/grants/TeamGrantField.vue'),
      defaults: { teamId: '', minRole: '' },
      order: 20,
    })
    // Stores the option's ladders on the first request (insert-if-missing).
    if (server) addNitroPlugin(resolver.resolve('./runtime/server/plugins/ladders'))
    // Creates the `seed` teams and projects whose slug is free, when `seed.enabled` is on at runtime (`NUXT_TEAMS_SEED_ENABLED`).
    if (server && (seedTeams.length || seedProjects.length)) addNitroPlugin(resolver.resolve('./runtime/server/plugins/seed'))

    // Uploaded team images live in NuxtHub Blob; `#teams/image-blob` is `null` without `imageUpload`, so the shared
    // code stores and deletes nothing.
    defineVirtualRegistry(nuxt, {
      filename: '#teams/image-blob',
      target: 'server',
      collect: () => imageUpload && server,
      contents: enabled => enabled ? `export { blob } from '@nuxthub/blob'\n` : 'export const blob = null\n',
    })
    addTypeTemplate({
      filename: 'types/teams-image-blob.d.ts',
      getContents: () => `declare module '#teams/image-blob' {
  export const blob: {
    put(pathname: string, body: Uint8Array, options?: { contentType?: string, prefix?: string, addRandomSuffix?: boolean }): Promise<{ pathname: string }>
    get(pathname: string): Promise<Blob | null>
    del(pathnames: string | string[]): Promise<void>
    list(options?: { prefix?: string, cursor?: string }): Promise<{ blobs: { pathname: string }[], hasMore: boolean, cursor?: string }>
  } | null
}
`,
    }, { nitro: true, nuxt: true })

    // Optional integrations, checked once every module has registered (they may come after this one in `modules`).
    if (server) nuxt.hook('modules:done', () => {
      // `plan` mapping rules: an active subscription to the plan.
      if (hasNuxtModule('@frigear-nu/subscriptions', nuxt)) {
        addNitroPlugin(resolver.resolve('./runtime/server/plugins/subscriptions'))
      }
      // The `teams` claim of id tokens and userinfo, with the `teams` / `teams:read` scope.
      if (hasNuxtModule('@frigear-nu/oauth-server', nuxt)) {
        addNitroPlugin(resolver.resolve('./runtime/server/plugins/oauth-claims'))
      }
    })

    // --- App runtime ----------------------------------------------------------------------
    addImports([
      { name: 'useTeamLinks', from: resolver.resolve('./runtime/app/composables/useTeamLinks') },
      { name: 'useTeamSection', from: resolver.resolve('./runtime/app/composables/useTeamSection') },
      { name: 'useTeamActions', from: resolver.resolve('./runtime/app/composables/useTeamActions') },
      { name: 'useTeamMemberActions', from: resolver.resolve('./runtime/app/composables/useTeamMemberActions') },
      { name: 'useTeamMappingActions', from: resolver.resolve('./runtime/app/composables/useTeamMappingActions') },
      { name: 'useProjectActions', from: resolver.resolve('./runtime/app/composables/useProjectActions') },
      { name: 'useProjectMemberActions', from: resolver.resolve('./runtime/app/composables/useProjectMemberActions') },
      { name: 'useProjectTeamActions', from: resolver.resolve('./runtime/app/composables/useProjectTeamActions') },
      { name: 'useTeamsTranslate', from: resolver.resolve('./runtime/app/composables/useTeamsTranslate') },
    ])
    addComponentsDir({ path: resolver.resolve('./runtime/app/components') })

    addModulePages(MODULE_NAME, resolver, [
      // The pages find their section from the route name (`teamSectionListRouteName`).
      ...sections.flatMap(section => [
        { name: teamSectionListRouteName(section.path), path: section.list, file: './runtime/app/pages/teams.vue' },
        { name: teamSectionTeamRouteName(section.path), path: section.team, file: './runtime/app/pages/team.vue' },
      ]),
      { name: 'teams-admin', path: adminPath, file: './runtime/app/pages/admin.vue' },
      { name: 'teams-admin-team', path: adminTeamPath, file: './runtime/app/pages/admin-team.vue' },
      { name: PROJECTS_LIST_ROUTE_NAME, path: projectPages?.list, file: './runtime/app/pages/projects.vue' },
      { name: PROJECTS_PROJECT_ROUTE_NAME, path: projectPages?.project, file: './runtime/app/pages/project.vue' },
      { name: 'teams-admin-projects', path: adminProjectsPath, file: './runtime/app/pages/admin-projects.vue' },
      { name: 'teams-admin-project', path: adminProjectPath, file: './runtime/app/pages/admin-project.vue' },
    ])

    // A "Teams" tab on the staff operation page (`admin.operations`, owned by `@frigear-nu/operations`), without
    // importing operations: a tab for an area nobody renders is harmless.
    if (adminTeamPath && settings.operationsTab !== false && hasNuxtModule('@frigear-nu/widget')) {
      const { extendTabs } = await import('@frigear-nu/widget/utils')
      extendTabs(nuxt, 'admin.operations', {
        id: 'teams',
        component: resolver.resolve('./runtime/app/tabs/OwnerTeams.vue'),
        order: 20,
        label: 'Teams',
        labelKey: 'teams.admin.tabs.teams',
        icon: 'i-lucide-users-round',
        props: { ownerType: 'operation' },
        permission: teamsAccess.permissions.manage,
      })
    }

    // Dashboard: this module's items on `crew.home` (`runtime/dashboard.ts`), and on the hub's dashboard when there is a hub.
    if (hasNuxtModule('@frigear-nu/dashboard')) {
      const { extendDashboard, extendHubDashboard } = await import('@frigear-nu/dashboard/utils')
      const dashboardItems = teamsDashboardItems(path => resolver.resolve(path))
      extendDashboard(nuxt, TEAMS_DASHBOARD, dashboardItems)
      extendHubDashboard(nuxt, dashboardItems, { except: TEAMS_DASHBOARD })
      // The items' data, loaded together in one request (`GET /api/dashboard/preload`).
      registerPreloadProvider(nuxt, { area: 'dashboard', key: 'teams:dashboard:mine', handler: resolver.resolve('./runtime/server/preload/my-teams') })
    }

    addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus'), menu: 'admin.nav' })
  },
})
