import {
  addComponent,
  addPlugin,
  addServerImportsDir,
  addNitroPlugin,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
} from '@nuxt/kit'
import { addModuleRoutes, extendDatabaseTable, registerDatabaseTable, registerSearchIndex, registerLocales, registerTailwindSource, resolvePagePath, addOptionalMenuSource, addModulePages, defineVirtualRegistry, inlineModuleRuntime, isClientOnlyApp, readLocaleRouting, serverModuleDependencies } from '@frigear-nu/module-kit/utils'
import { AUTH_WIDGET_AREAS, registerAccess, setAuthUserStore } from '@frigear-nu/auth/utils'
import { resolveAuthMode } from '@frigear-nu/auth/mode'
import { setNotifyRecipientStore } from '@frigear-nu/notify/utils'
import { USERS_SELF_SERVICE, usersAccess } from './runtime/access'
import { USERS_MAX_AVATAR_BYTES } from './runtime/utils/avatar'
import type { ModuleRoute } from '@frigear-nu/module-kit/utils'
import { resolve as resolvePath } from 'node:path'
import { readTermsFiles } from './terms'
import type { ModuleOptions, PublicModuleOptions, UserDeletedContext, UsersAdminListContext, UsersDtoContext, UsersMembershipFilterContext, UsersTermsAcceptedContext, UsersTermsRuntimeConfig } from './types'

export type {
  AdminUserDto,
  ModuleOptions,
  ProfileDto,
  PublicModuleOptions,
  UserDeletedContext,
  UserDtoExtensions,
  UserRef,
  UsersAdminListContext,
  UsersDtoContext,
  UsersDtoKind,
  UsersDtoRow,
  UsersMembershipFilterContext,
  UserTermsAcceptanceDto,
  UserTermsStatusDto,
  UsersPublicTerms,
  UsersTermsAcceptedContext,
  UsersTermsSource,
} from './types'

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /** Supplies the optional membership filters for the admin users list. */
    'users:admin:membership-filter': (ctx: UsersMembershipFilterContext) => void | Promise<void>
    /** A user was deleted (after their row is gone): remove what you keep about them. */
    'users:deleted': (ctx: UserDeletedContext) => void | Promise<void>
    /**
     * The module built user DTOs (`kind`: the staff DTOs, the caller's profile, or refs for other modules): add your fields
     * to `dtos[i]` from `rows[i]` (the full row, your columns included). Once per response; never query here.
     */
    'users:dto': (ctx: UsersDtoContext) => void | Promise<void>
    /** The staff users list (and exports built on its query): push `search` (ORed with `q`) and `filters` (ANDed) conditions. Never query here. */
    'users:admin:list': (ctx: UsersAdminListContext) => void | Promise<void>
    /** A user accepted the current terms (`users.terms`), on the registration form or at the prompt; the history row is written. */
    'users:terms:accepted': (ctx: UsersTermsAcceptedContext) => void | Promise<void>
  }
}

declare module 'nuxt/schema' {
  interface NuxtConfig {
    users?: ModuleOptions
  }

  interface RuntimeConfig {
    users?: {
      verifyEmailChange: boolean
      /** The app's i18n locale codes (filled at `modules:done`): the languages `users.locale` accepts. Empty: any short BCP-47 tag. */
      locales: string[]
      /** The terms (`users.terms`) with the hash of each locale's file, read at build time; `null` when off. */
      terms: UsersTermsRuntimeConfig | null
    }
  }

  interface PublicRuntimeConfig {
    users?: PublicModuleOptions
  }
}

export default defineNuxtModule<ModuleOptions>({
  meta: { name: '@frigear-nu/users', configKey: 'users' },
  defaults: {
    settings: {},
  },
  // `@frigear-nu/mcp` is only installed when `settings.mcp` is on.
  moduleDependencies: nuxt => ({
    // Uploaded avatars are stored in NuxtHub Blob: it is turned on only with `avatarUpload`.
    ...serverModuleDependencies(nuxt, { '@nuxthub/core': nuxt.options.users?.avatarUpload === true ? { version: '>=0.10', defaults: { blob: true } } : { version: '>=0.0.1' } }),
    '@frigear-nu/module-kit': {
      version: '>=0.0.1',
    },
    // Sign-in, sessions and `requireAuth`: the users module only says who the users are.
    '@frigear-nu/auth': {
      version: '>=0.0.1',
    },
    // Email and password change notices are dispatched through it.
    '@frigear-nu/notify': {
      version: '>=0.0.1',
    },
    '@frigear-nu/menu': {
      version: '>=0.0.1',
      optional: true,
    },
    '@frigear-nu/widget': {
      version: '>=0.0.0',
      optional: true,
    },
    // The admin shell and, through `@frigear-nu/ui`, the page patterns (`PageHeading`, `TableCard`, ...) the admin pages use.
    '@frigear-nu/admin': {
      version: '>=0.0.0',
      optional: true,
    },
    ...(nuxt.options.users?.settings?.mcp === true ? serverModuleDependencies(nuxt, { '@frigear-nu/mcp': { version: '>=0.0.1' } }) : {}),
  }),
  async setup(options, nuxt) {
    const resolver = createResolver(import.meta.url)
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))
    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    const settings = options.settings ?? {}
    // Auth's resource mode (`authentication.mode: 'resource'`): people sign in at an issuer, which owns their email
    // address and password. No cookie sessions and no sign-in links here, so the routes that change how someone signs
    // in (email, password, the email change links, resending a sign-in link) are not registered.
    const signInHere = resolveAuthMode(nuxt) !== 'resource'
    // A client-only app (`isClientOnlyApp`, e.g. a mobile app) calls a remote API: no routes, store or Nitro plugins.
    const server = !isClientOnlyApp(nuxt)
    if (!signInHere && settings.verifyEmailChange) {
      console.warn('[@frigear-nu/users] `settings.verifyEmailChange` does nothing with `authentication.mode: \'resource\'`: the email address changes at the issuer.')
    }

    // The one user picker other modules use (`<UserPicker v-model="userId" />`): search by name (and email where the
    // search route shows it), single or multiple, with "Create user" for callers holding `users:create`.
    addComponent({ name: 'UserPicker', filePath: resolver.resolve('./runtime/app/components/UserPicker.vue') })

    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/db/schema.${dialect}`,
    })
    // `users.searchText`, recomputed by the `search:reindex` task.
    registerSearchIndex(nuxt, { name: 'users', handler: resolver.resolve('./runtime/server/search-index') })

    if (server) {
      // Lets `@frigear-nu/auth` read and write users: sign-in flows, and the user a bearer token belongs to.
      setAuthUserStore(nuxt, resolver.resolve('./runtime/server/user-store'))
      // Lets `notifyUser` of `@frigear-nu/notify` find a user's email address and phone number.
      setNotifyRecipientStore(nuxt, resolver.resolve('./runtime/server/notify-recipients'))

      // The emails this module sends, as templates @frigear-nu/email-templates renders when installed.
      nuxt.hook('notify:email:templates', sources => sources.push({ dir: resolver.resolve('./runtime/emails') }))
      addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    }
    inlineModuleRuntime(nuxt, resolver)

    // --- Self-service: the signed-in user changes their own profile, email and password --------------
    // Every route of the module, read off two tables (paths relative to `/api/users` and `/api/admin/users`;
    // `usersApi` in `runtime/utils/api.ts` builds the same URLs for app code and tests).
    const selfRoutes: ModuleRoute[] = [
      { method: 'patch', path: 'me', file: 'me/profile.patch' },
      { method: 'put', path: 'me/locale', file: 'me/locale.put' },
    ]
    if (signInHere) {
      selfRoutes.push(
        { method: 'put', path: 'me/email', file: 'me/email.put' },
        { method: 'put', path: 'me/password', file: 'me/password.put' },
      )
    }

    if (signInHere && settings.verifyEmailChange) {
      // The emailed links open pages (`/auth/verify-email-change`, `/auth/revert-email-change`) that only read
      // (GET); the change is applied by their buttons (POST), so mail scanners and link previews use nothing up.
      selfRoutes.push(
        { method: 'get', path: 'email-change', file: 'me/email-change.get' },
        { method: 'post', path: 'email-change/confirm', file: 'me/email-change-confirm.post' },
        { method: 'get', path: 'email-change/revert', file: 'me/email-change-revert.get' },
        { method: 'post', path: 'email-change/revert', file: 'me/email-change-revert.post' },
      )
      // The pages need `@nuxt/ui`, which may be installed by another module, so this waits until every module is set up.
      nuxt.hook('modules:done', () => {
        if (!hasNuxtModule('@nuxt/ui', nuxt)) {
          console.warn('[@frigear-nu/users] `settings.verifyEmailChange` is on, but `@nuxt/ui` is not installed: add your own pages at `/auth/verify-email-change` and `/auth/revert-email-change` (see the users module docs).')
          return
        }
        addModulePages('@frigear-nu/users', resolver, [
          { name: 'users-verify-email-change', path: '/auth/verify-email-change', file: './runtime/app/pages/verify-email-change.vue' },
          { name: 'users-revert-email-change', path: '/auth/revert-email-change', file: './runtime/app/pages/revert-email-change.vue' },
        ])
      })
      registerDatabaseTable(nuxt, {
        resolver,
        schema: dialect => `./runtime/db/email-changes.${dialect}`,
      })
    }
    // Uploaded avatars: the caller's own (`PUT`/`DELETE me/avatar`) and the public image route. Their files live in
    // NuxtHub Blob; `#users/avatar-blob` is `null` without `avatarUpload`, so the shared code stores and deletes nothing.
    const avatarUpload = options.avatarUpload === true
    if (avatarUpload) {
      selfRoutes.push(
        { method: 'put', path: 'me/avatar', file: 'me/avatar.put' },
        { method: 'delete', path: 'me/avatar', file: 'me/avatar.delete' },
        { method: 'get', path: 'avatars/:userId/:file', file: 'avatar.get' },
      )
    }
    defineVirtualRegistry(nuxt, {
      filename: '#users/avatar-blob',
      target: 'server',
      collect: () => avatarUpload && server,
      contents: enabled => enabled ? `export { blob } from '@nuxthub/blob'\n` : 'export const blob = null\n',
    })
    addTypeTemplate({
      filename: 'types/users-avatar-blob.d.ts',
      getContents: () => `declare module '#users/avatar-blob' {
  export const blob: {
    put(pathname: string, body: Uint8Array, options?: { contentType?: string, prefix?: string, addRandomSuffix?: boolean }): Promise<{ pathname: string }>
    get(pathname: string): Promise<Blob | null>
    del(pathnames: string | string[]): Promise<void>
    list(options?: { prefix?: string, cursor?: string }): Promise<{ blobs: { pathname: string }[], hasMore: boolean, cursor?: string }>
  } | null
}
`,
    }, { nitro: true, nuxt: true })

    if (settings.mcp === true && server) {
      const { addMcpDefinitions } = await import('@frigear-nu/mcp/utils')
      addMcpDefinitions(nuxt, resolver.resolve('./runtime/server/mcp'))
    }

    // --- Terms acceptance (`users.terms`): off unless the host names its terms files ------------------------------------
    // The version and the SHA-256 of every file are read here, at build time: Workers have no file system at runtime.
    // Needs the server and sign-in here (the routes are session only).
    let terms: UsersTermsRuntimeConfig | null = null
    if (options.terms && (!server || !signInHere)) {
      console.warn('[@frigear-nu/users] `users.terms` needs sessions on this server: it does nothing in a client-only app or with `authentication.mode: \'resource\'`.')
    }
    else if (options.terms) {
      const files = readTermsFiles(nuxt.options.rootDir, options.terms.files)
      for (const warning of files.warnings) console.warn(warning)
      terms = {
        version: files.version,
        url: options.terms.url,
        ...(options.terms.privacyUrl ? { privacyUrl: options.terms.privacyUrl } : {}),
        hashes: Object.fromEntries(Object.entries(files.locales).map(([locale, file]) => [locale, file.hash])),
      }
      // The terms files are part of the build: a changed file must rebuild (dev reloads with it).
      nuxt.options.watch.push(...Object.values(options.terms.files).map(file => resolvePath(nuxt.options.rootDir, file)))

      // The history (`user_terms_acceptances`) and the latest version on the user (`users.acceptedTermsVersion`).
      registerDatabaseTable(nuxt, { resolver, schema: dialect => `./runtime/db/terms.${dialect}` })
      extendDatabaseTable(nuxt, { resolver, file: dialect => `./runtime/db/terms-users.${dialect}` })
      selfRoutes.push(
        { method: 'get', path: 'me/terms', file: 'me/terms.get' },
        { method: 'post', path: 'me/terms', file: 'me/terms.post' },
      )
      // Records the acceptance of the registration form and the `terms` claim of a frigear.nu login, and removes a
      // deleted user's history.
      addNitroPlugin(resolver.resolve('./runtime/server/plugins/terms'))
      // Applications that sign in here get the latest acceptance as the `terms` claim (profile scope).
      if (hasNuxtModule('@frigear-nu/oauth-server', nuxt)) {
        addNitroPlugin(resolver.resolve('./runtime/server/plugins/terms-claims'))
      }

      nuxt.hook('modules:done', () => {
        // The prompt for terms a signed-in user has not accepted (a modal through `@nuxt/ui`'s overlays).
        if (hasNuxtModule('@nuxt/ui', nuxt) && hasNuxtModule('@frigear-nu/ui', nuxt)) {
          addPlugin({ src: resolver.resolve('./runtime/app/plugins/terms-gate.client'), mode: 'client' })
        }
        else {
          console.warn('[@frigear-nu/users] `users.terms` is on, but `@nuxt/ui` or `@frigear-nu/ui` is not installed: there is no prompt for new terms, check `GET /api/users/me/terms` yourself.')
        }
      })
      // The checkbox of the registration form (`auth.register`), and the accepted terms on the profile page
      // (`account.profile` of `@frigear-nu/account`).
      if (hasNuxtModule('@frigear-nu/widget')) {
        const { extendWidgets } = await import('@frigear-nu/widget/utils')
        extendWidgets(nuxt, AUTH_WIDGET_AREAS.register, { id: 'users-register-terms', component: resolver.resolve('./runtime/app/widgets/UsersRegisterTerms.vue'), order: 90 })
        extendWidgets(nuxt, 'account.profile', { id: 'users-account-terms', component: resolver.resolve('./runtime/app/widgets/UsersAccountTerms.vue'), order: 50 })
      }
    }

    addModuleRoutes(resolver, selfRoutes, { base: '/api/users' })

    nuxt.options.runtimeConfig.users = { verifyEmailChange: settings.verifyEmailChange === true, locales: [], terms }
    // The user's language is one of the app's i18n locales; read once every module had the chance to add some.
    nuxt.hook('modules:done', () => {
      const locales = (nuxt.options as { i18n?: { locales?: Array<string | { code: string }> } }).i18n?.locales ?? []
      nuxt.options.runtimeConfig.users!.locales = locales.map(locale => typeof locale === 'string' ? locale : locale.code)
      // Fills an empty `users.locale` with the app's language at sign-in and on a language switch (never overwrites
      // it). Only with i18n, whose plugin it waits for (`dependsOn`); without it there is no language to save.
      if (hasNuxtModule('@nuxtjs/i18n', nuxt)) {
        addPlugin({ src: resolver.resolve('./runtime/app/plugins/remember-locale.client'), mode: 'client' })
        // Shows the site in a signed-in user's saved language, redirecting on the server before anything renders.
        // Not in client mode, where `@frigear-nu/auth` shows the app in the saved language itself.
        if (resolveAuthMode(nuxt) !== 'client') {
          nuxt.options.runtimeConfig.public.users!.localeRouting = readLocaleRouting(nuxt)
          addPlugin(resolver.resolve('./runtime/app/plugins/apply-locale'))
        }
      }
      // Applications that sign in here get `users.locale` as the OIDC `locale` claim.
      if (server && hasNuxtModule('@frigear-nu/oauth-server', nuxt)) {
        addNitroPlugin(resolver.resolve('./runtime/server/plugins/oauth-claims'))
      }
    })
    addTypeTemplate({
      filename: 'types/users-locale.d.ts',
      getContents: () => `declare module '#app' {
  interface RuntimeNuxtHooks {
    /**
     * The visitor picked a language in the site's language menu. Call it before navigating there: a signed-in user's
     * choice is saved on their account and applies at once.
     */
    'users:locale:choose': (locale: string) => void | Promise<void>
  }
}

export {}
`,
    }, { nuxt: true })
    // Signed in with frigear.nu: its `locale` claim becomes the user's language here.
    if (server) addNitroPlugin(resolver.resolve('./runtime/server/plugins/frigear-locale'))

    // --- User administration (staff) ---------------------------------------------------------
    const withAdmin = !!settings.admin
    // Self-service `profile:*` always; the staff `users:*` permissions with the admin API (`runtime/access.ts`).
    registerAccess(nuxt, usersAccess, withAdmin ? {} : { permissions: USERS_SELF_SERVICE })
    const adminOptions = typeof settings.admin === 'object' ? settings.admin : {}
    // The admin pages live in the admin shell of `@frigear-nu/admin`, so they only exist with it.
    const withAdminShell = hasNuxtModule('@frigear-nu/admin')
    if (withAdmin && !withAdminShell) {
      console.warn('[@frigear-nu/users] `settings.admin` is on, but `@frigear-nu/admin` is not installed: the admin API is registered, the admin pages are not.')
    }
    const adminPagePath = withAdmin && withAdminShell
      ? resolvePagePath(adminOptions.page ?? true, (await import('@frigear-nu/admin/utils')).adminRoute(nuxt, 'users'))
      : undefined

    if (withAdmin) {
      // Static segments (`new`, `stats`) win over `:id` in the router. Resource mode sends no sign-in links (no resend).
      addModuleRoutes(resolver, [
        { method: 'get', path: '', file: 'admin/users.get' },
        { method: 'post', path: '', file: 'admin/users.post' },
        { method: 'get', path: 'new', file: 'admin/new.get' },
        { method: 'get', path: 'stats', file: 'admin/stats.get' },
        { method: 'get', path: ':id', file: 'admin/user.get' },
        { method: 'patch', path: ':id', file: 'admin/user.patch' },
        { method: 'delete', path: ':id', file: 'admin/user.delete' },
        { method: 'delete', path: ':id/avatar', file: 'admin/user-avatar.delete' },
        ...(signInHere ? [{ method: 'post', path: ':id/resend', file: 'admin/user-resend.post' } as const] : []),
        // The terms history (`users:pii`), with `users.terms`.
        ...(terms ? [{ method: 'get', path: ':id/terms', file: 'admin/user-terms.get' } as const] : []),
      ], { base: '/api/admin/users' })

      if (adminPagePath) {
        addModulePages('@frigear-nu/users', resolver, [
          { name: 'users-admin', path: adminPagePath, file: './runtime/app/pages/admin.vue' },
          { name: 'users-admin-user', path: `${adminPagePath.replace(/\/+$/, '')}/:id(\\d+)`, file: './runtime/app/pages/admin-user.vue' },
        ])
      }

      // Contributes to the admin dashboard and owns the `admin.users` tab area of the user page (modules add tabs
      // with `extendTabs(nuxt, 'admin.users', ...)`) when @frigear-nu/widget is installed. Only with the admin shell: they
      // render inside its pages and use `@frigear-nu/ui`, which it brings.
      if (withAdminShell && hasNuxtModule('@frigear-nu/widget')) {
        const { extendTabs } = await import('@frigear-nu/widget/utils')
        extendTabs(nuxt, 'admin.users', {
          id: 'overview',
          component: resolver.resolve('./runtime/app/tabs/Overview.vue'),
          order: 0,
          label: 'Overview',
          labelKey: 'users.admin.tabs.overview',
          icon: 'i-lucide-user',
        })
        // Items of the dashboard `admin` with @frigear-nu/dashboard installed, else widgets of the admin areas.
        const { extendAdminDashboard } = await import('@frigear-nu/admin/utils')
        extendAdminDashboard(nuxt, {
          id: 'users-new-users-stat',
          component: resolver.resolve('./runtime/app/widgets/NewUsersStat.vue'),
          title: 'New users',
          titleKey: 'users.admin.dashboard.newUsersStat',
          order: 10,
          size: { cols: 1, maxCols: 2 },
          // Shown to staff who may read the numbers (the route checks it too).
          permission: usersAccess.permissions.list,
        }, 'top')
        extendAdminDashboard(nuxt, {
          id: 'users-new-users',
          component: resolver.resolve('./runtime/app/widgets/NewUsers.vue'),
          title: 'Latest sign-ups',
          icon: 'i-lucide-users',
          titleKey: 'users.admin.dashboard.newUsers',
          order: 20,
          size: { cols: 2, minCols: 1, maxCols: 4, rows: 2 },
          permission: usersAccess.permissions.list,
        })
      }
    }

    if (adminPagePath) {
      addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/admin-menus'), menu: 'admin' })
      // ⌘K: "Add user" under Actions, and a Users group that finds people as you type.
      const { registerAdminSearch } = await import('@frigear-nu/admin/utils')
      registerAdminSearch(nuxt, resolver.resolve('./runtime/app/admin-search'))
    }

    nuxt.options.runtimeConfig.public.users = {
      profilePath: settings.profilePath,
      mcp: settings.mcp === true,
      pages: { admin: adminPagePath },
      ...(terms ? { terms: { version: terms.version, url: terms.url, ...(terms.privacyUrl ? { privacyUrl: terms.privacyUrl } : {}) } } : {}),
      avatarUpload,
      maxAvatarBytes: options.maxAvatarBytes ?? USERS_MAX_AVATAR_BYTES,
    }
  },
})
