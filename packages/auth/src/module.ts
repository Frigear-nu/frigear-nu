import {
  addComponent,
  addImports,
  addPlugin,
  addServerHandler,
  addTemplate,
  addServerImports,
  addServerImportsDir,
  addNitroPlugin,
  addServerTemplate,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  getNitroVersion,
  hasNuxtModule,
  resolvePath,
  tryResolveModule,
  useLogger,
} from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import {
  extendDatabaseTable,
  addModuleRoutes,
  registerDatabaseTable,
  registerLocales,
  registerTailwindSource,
  resolvePagePath,
  addModulePages,
  addOptionalMenuSource,
  inlineModuleRuntime,
  addOptionalImports,
  defineVirtualRegistry,
  readLocaleRouting,
  isClientOnlyApp,
  isSeedEnabled,
  registerSeed,
} from '@frigear-nu/module-kit/utils'
import type { ModuleRoute } from '@frigear-nu/module-kit/utils'
import type { LocaleRouting } from '@frigear-nu/module-kit/server'
import type { Nitro, NitroConfig } from 'nitropack'
import { lowerFirst } from 'scule'
import { isAbsolute, resolve } from 'node:path'
import { readdir, readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import type {
  AuthResolverDefinition,
  AuthRouteRules,
  AuthSettings,
  ModuleOptions,
  OAuthProvider,
  PublicModuleOptions,
} from './types'
import type {
  AuthUserStoreRegistration,
  SessionUserFilterRegistration,
  PolicyFileRegistration,
  RoleProviderRegistration,
  RoleRequirementRegistration,
} from './runtime/utils/build'
import { registerAccess, sessionMapperContents } from './runtime/utils/build'
import { seedAccess } from './runtime/utils/seed-access'
import { accessTypes, compileAccess, routeRulePermissions, sharedPolicyImportErrors } from './runtime/utils/access-compile'
import { pickAccessRouteRules } from './runtime/utils/route-rules'
import type { CompiledAccess, RoleRegistration } from './runtime/utils/access-compile'
import type { PermissionDefinition, ScopeDefinition } from './runtime/utils/permissions'
import type { AuthorizationBeforeContext, AuthorizationRolesContext } from './runtime/types'
import { USER_TOKEN_PREFIX } from './runtime/utils/tokens'
import { extendGrants, registeredGrantKinds } from './runtime/utils/grants-build'
import type { GrantFieldMeta, GrantKindRegistration } from './runtime/utils/grants'
import type { AuthEmailContext } from './runtime/server/utils/auth-email'
import type { AuthCredentialsChangedContext } from './runtime/server/utils/credentials'
import type { AuthUserCreatedContext } from './runtime/server/utils/user-created'
import type { FrigearLoginContext } from './runtime/server/utils/frigear-login'
import type { AuthAppConfig, AuthClientPublicConfig } from './runtime/client/types'
import { resolveAuthMode } from './runtime/mode'
import type { AuthMode } from './runtime/mode'
import { isSafeRedirect } from './runtime/utils/redirect'
import {
  assertNoClientSecretInBundle,
  checkNativeStorage,
  clientPublicPaths,
  findGuardRules,
  isPackageInstalled,
  mergeClientPublicConfig,
  NATIVE_PLUGIN_PACKAGES,
  nativeLoaderTemplate,
  nativeLoaderTypes,
  parseStorageOption,
  resolveNativeRedirectUri,
  resolvePendingTtlSeconds,
  SECRET_ENV_NAMES,
  TAURI_PLUGIN_KEYS,
} from './client-build'
import type { NativePluginKey } from './client-build'
import { applyDevSessionCookie } from './session-cookie'

export type {
  AuthAppConfig,
  AuthClientPublicConfig,
  AuthMode,
  AuthStatus,
  ClientModuleOptions,
  AuthCreatedTokenDto,
  AuthPasskeyDto,
  AuthResolverDefinition,
  AuthRouteRules,
  AuthScopeDto,
  AuthSettings,
  AuthTokenDto,
  FrigearHandoffDto,
  FrigearHandoffOpenContext,
  FrigearHandoffStartDto,
  ModuleOptions,
  OAuthProvider,
  OAuthProviderButton,
  OAuthProviderOptions,
  PublicModuleOptions,
} from './types'
export type { AuthCredentialsChangedContext, AuthCredentialsChangeReason } from './runtime/server/utils/credentials'
export type { FrigearLoginContext } from './runtime/server/utils/frigear-login'
export type { AuthUserCreatedContext, AuthUserCreatedSource } from './runtime/server/utils/user-created'

// Only same-site paths are followed after sign in (`isSafeRedirect`, as on the server).
function resolveAfterLogin(path: string | undefined) {
  return isSafeRedirect(path) ? path : '/'
}

declare module 'nuxt/schema' {
  interface NuxtConfig {
    authentication?: ModuleOptions
  }

  interface RuntimeConfig {
    authentication?: {
      tokenTtlDays: number | null
      apiTokenPrefix: string
      // Revoke a user's API tokens on a password reset or a reverted email change (`apiTokens.revokeOnReset`).
      revokeTokensOnReset: boolean
      magicLinkSignUp: boolean
      magicLinkCooldown: number
      // Seconds an invite link (staff created the account) stays valid (`settings.inviteTtl`, default 7 days).
      inviteTtl: number
      // Build emailed links from the request origin when no site URL is set (`settings.trustRequestOrigin`).
      trustRequestOrigin: boolean
      // Minimum seconds between two password reset emails for one user (`settings.passwordReset.cooldown`).
      passwordResetCooldown: number
      // Throttling of the sign-in routes (`settings.rateLimit`); `enabled` is false under `nuxt dev`.
      rateLimit: { enabled: boolean, windowSeconds: number, login: number, loginIp: number, requests: number, ipHeader: string, xForwardedFor: boolean }
    }
    // Encrypts kept OAuth tokens (`NUXT_AUTH_TOKENS_KEY`); else `NUXT_SESSION_PASSWORD` when set (the old fallback), else
    // a key derived from `NUXT_APP_SECRET`.
    authTokensKey?: string
    // Set by the host (e.g. from the CI preview marker). Enables "Log in with frigear.nu" without `frigear.sso`.
    previewDeployment?: boolean
    frigear?: {
      // frigear.nu is used as the identity provider when `url`, `clientId` and `clientSecret` are set.
      // `scopes`: what the login asks for (space separated, default `openid profile email`). `stepUpScopes`: extra scopes
      // a login may add with `/auth/frigear?scope=...` (space separated allowlist, default none).
      sso?: { url?: string, clientId?: string, clientSecret?: string, scopes?: string, stepUpScopes?: string }
      // Use the frigear.nu user id as the local `users.id` (existing users matched by email are re-keyed).
      forceId?: boolean
      // Apply the role claim of frigear.nu to the local user at every login, through `roleMap`. Only on when `roleMap`
      // maps a role; `false` turns it off.
      syncRole?: boolean
      // frigear.nu role -> local role (`NUXT_FRIGEAR_ROLE_MAP`, JSON). A missing or unlisted role becomes `defaultRole`.
      roleMap?: Record<string, string> | string
      // The role of a user whose claim is missing or not in `roleMap`. Defaults to `user`.
      defaultRole?: string
      // Keep the frigear.nu tokens in `auth_oauth_tokens` (`getOAuthAccessToken`). Defaults to `oauth.frigear.keepTokens`.
      keepTokens?: boolean
      // The browser handoff (`oauth.frigear.handoff`, set at build time). `returnUrl` (`NUXT_FRIGEAR_HANDOFF_RETURN_URL`):
      // a deep link the browser's "signed in" page offers to bring the app forward, e.g. `myapp:/auth/return`.
      handoff?: { enabled?: boolean, returnUrl?: string }
      // How the app's i18n puts locales in paths and its cookie (filled at `modules:done`; `null` without i18n): the
      // login sends the page's language as `ui_locales` and takes the `locale` claim only in one of these locales.
      i18n?: LocaleRouting | null
    }
  }

  interface PublicRuntimeConfig {
    authentication?: PublicModuleOptions
    // The public URL of the site (`NUXT_PUBLIC_SITE_URL`); emailed links point here (`authSiteOrigin`).
    siteUrl?: string
  }

  interface AppConfigInput {
    authentication?: AuthAppConfig
  }
}

declare module 'nitropack' {
  // The access route rules (`AuthRouteRules`), enforced on `/api/**` by auth and on pages by authorization.
  interface NitroRouteConfig {
    permission?: AuthRouteRules['permission']
    authenticated?: AuthRouteRules['authenticated']
    guest?: AuthRouteRules['guest']
  }
  interface NitroRouteRules {
    permission?: AuthRouteRules['permission']
    authenticated?: AuthRouteRules['authenticated']
    guest?: AuthRouteRules['guest']
  }
  interface NitroRuntimeHooks {
    /**
     * The single host override (≈ Laravel's `Gate::before`), fired by `authorize` / `allows` / `canGrantScope` after the
     * credential checks. Vote with `ctx.allow()` / `ctx.deny()`: any deny (or a listener that throws) denies, otherwise
     * any allow allows and skips roles and policies. Identify the caller from `ctx.user`, never from the session.
     * To look at what the user may do, use `subjectAllowed`, never `allows` / `authorize` on the same permission: those
     * fire this hook again (endless recursion).
     */
    'authorization:before': (ctx: AuthorizationBeforeContext) => void | Promise<void>
    /**
     * Fired while a user's roles are resolved (once per request and user): push to or remove from `ctx.roles` (an
     * environment allowlist, a directory). Requirements and inheritance apply afterwards. A throw leaves no roles.
     */
    'authorization:roles': (ctx: AuthorizationRolesContext) => void | Promise<void>
    /** An auth email (magic link, email verification) is about to be sent; replace `ctx.notification`'s subject/body to brand it. */
    'auth:email': (ctx: AuthEmailContext) => void | Promise<void>
    /**
     * A user's password was changed or reset, or their email changed (`notifyAuthCredentialsChanged`). Fired after the
     * change is stored, and after the user's other cookie sessions were ended; end other sessions the old credentials
     * opened here.
     */
    'auth:credentials:changed': (ctx: AuthCredentialsChangedContext) => void | Promise<void>
    /**
     * An account was just created (`notifyAuthUserCreated`): by the registration form, an emailed sign-up link, a first
     * OAuth, frigear.nu or passkey sign-in, or by staff (`ctx.source`). `ctx.extras` is what the registration form's
     * widgets (`auth.register`) sent, keyed by module name. A listener that throws is logged; sign-up goes on.
     */
    'auth:user:created': (ctx: AuthUserCreatedContext) => void | Promise<void>
    /**
     * Someone signed in with frigear.nu (both the redirect login and the browser handoff): the local user is synced,
     * the session not started yet. `ctx.claims` are the verified id token's claims filled in by userinfo about the same
     * user. A listener that changes the stored user replaces `ctx.user` with the stored row, so the session gets it.
     */
    'auth:frigear:login': (ctx: FrigearLoginContext) => void | Promise<void>
  }
}

const isExternalUrl = (value: string | undefined) => !!value && /^https?:\/\//.test(value)

const MODULE_NAME = '@frigear-nu/auth'

// The mode `moduleDependencies` picked the modules for, before Nuxt merged other modules' defaults into the options.
const dependencyModes = new WeakMap<Nuxt, AuthMode>()

// Server mode needs NuxtHub (an optional peer, since client mode does not): say so before Nuxt fails to load it.
async function assertNuxtHubInstalled(nuxt: Nuxt) {
  // Resolved the way Nuxt resolves module dependencies: from the app, its modules dirs, and Auth itself.
  const from = [nuxt.options.rootDir, ...nuxt.options.modulesDir].map(dir => pathToFileURL(`${dir.replace(/\/$/, '')}/`).href)
  from.push(import.meta.url)
  if (await tryResolveModule('@nuxthub/core', from)) return
  throw new Error(`[${MODULE_NAME}] ${nuxt.options.authentication?.mode === 'resource' ? 'Resource' : 'Server'} mode needs \`@nuxthub/core\` (the database): install it, or set \`authentication.mode: 'client'\` for an app without a server.`)
}

export default defineNuxtModule<ModuleOptions>({
  // Not `auth`: that key belongs to nuxt-auth-utils.
  meta: { name: MODULE_NAME, configKey: 'authentication' },
  defaults: {
    tokenTtlDays: null,
    settings: {
      password: true,
      webAuthn: false,
      pages: {},
    },
  },
  // The mode comes from the app's own config only (`resolveAuthMode`): client mode needs no server modules.
  moduleDependencies: async (nuxt) => {
    const mode = resolveAuthMode(nuxt)
    dependencyModes.set(nuxt, mode)
    if (mode === 'client') return { '@frigear-nu/module-kit': { version: '>=0.0.1' } }
    if (!nuxt.options._prepare) await assertNuxtHubInstalled(nuxt)
    return mode === 'resource' ? resourceDependencies : serverDependencies(nuxt)
  },
  setup(options, nuxt) {
    const resolver = createResolver(import.meta.url)
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))
    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    const mode = dependencyModes.get(nuxt) ?? resolveAuthMode(nuxt)
    if ((options.mode ?? 'server') !== mode) {
      throw new Error(`[${MODULE_NAME}] \`authentication.mode\` ${JSON.stringify(options.mode)} did not come from the app's config: set it under the \`authentication\` key of nuxt.config, not as inline module options or another module's default, so every module sees the same mode.`)
    }
    if (mode === 'client') return setupClientMode(options, nuxt, resolver)
    if (mode === 'resource') return setupResourceMode(options, nuxt, resolver)
    return setupServerMode(options, nuxt, resolver)
  },
})

const serverDependencies = (nuxt: Nuxt) => ({
  '@nuxthub/core': {
    version: '>=0.0.1',
  },
  '@frigear-nu/module-kit': {
    version: '>=0.0.1',
  },
  '@frigear-nu/notify': {
    version: '>=0.0.1',
  },
  '@frigear-nu/menu': {
    version: '>=0.0.1',
    optional: true,
  },
  'nuxt-auth-utils': {
    version: '>=0.0.1',
    // Only when passkeys are on: nuxt-auth-utils imports `@simplewebauthn/server` at setup to check it is
    // installed, which costs seconds on a cold boot.
    defaults: { webAuthn: nuxt.options.authentication?.settings?.webAuthn === true },
  },
})

// Resource mode: the server half without sign-in, so no nuxt-auth-utils and no menu entries of its own.
const resourceDependencies = {
  '@nuxthub/core': { version: '>=0.0.1' },
  '@frigear-nu/module-kit': { version: '>=0.0.1' },
  '@frigear-nu/notify': { version: '>=0.0.1' },
}

const byGrantOrder = (kinds: GrantKindRegistration[]) =>
  [...kinds].sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.kind.localeCompare(b.kind))

// Grant lists: who may see a record. Auth ships the `public` and `signed-in` kinds; other modules add theirs with `extendGrants`
// (`@frigear-nu/authorization`: `role`). The kinds are bundled once every module is done, as `#auth/grant-kinds` (the
// server half: schema, matches, members) and `#auth/grant-fields` (the editor's menu and each kind's field component).
function setupGrants(nuxt: Nuxt, resolver: ReturnType<typeof createResolver>) {
  extendGrants(nuxt, {
    kind: 'public',
    label: 'Everyone',
    labelKey: 'auth.grants.kinds.public',
    icon: 'i-lucide-globe',
    server: resolver.resolve('./runtime/server/grants/public'),
    order: 0,
  })
  extendGrants(nuxt, {
    kind: 'signed-in',
    label: 'Signed-in people',
    labelKey: 'auth.grants.kinds.signedIn',
    icon: 'i-lucide-user-check',
    server: resolver.resolve('./runtime/server/grants/signed-in'),
    order: 1,
  })

  addTypeTemplate({
    filename: 'types/auth-grants.d.ts',
    getContents: () => `declare module '#auth/grant-kinds' {
  import type { GrantKindDefinition } from ${JSON.stringify(resolver.resolve('./runtime/utils/grants'))}
  export const kinds: GrantKindDefinition<any>[]
}
declare module '#auth/grant-fields' {
  import type { Component } from 'vue'
  import type { GrantFieldMeta } from ${JSON.stringify(resolver.resolve('./runtime/utils/grants'))}
  export const grantFields: Array<GrantFieldMeta & { field?: () => Promise<{ default: Component }> }>
}
`,
  }, { nitro: true, nuxt: true })

  defineVirtualRegistry(nuxt, {
    filename: '#auth/grant-kinds',
    target: 'server',
    collect: () => byGrantOrder(registeredGrantKinds(nuxt)),
    contents: kinds => `${kinds.map((kind, index) => `import kind${index} from ${JSON.stringify(kind.server)}`).join('\n')}
export const kinds = [${kinds.map((_, index) => `kind${index}`).join(', ')}]
`,
  })

  defineVirtualRegistry(nuxt, {
    filename: 'auth/grant-fields.mjs',
    alias: '#auth/grant-fields',
    collect: () => byGrantOrder(registeredGrantKinds(nuxt)),
    contents: kinds => `export const grantFields = [${kinds.map(({ server: _server, field, ...meta }) => {
      const entry: GrantFieldMeta = { ...meta, hasField: !!field }
      return field
        ? `{ ...${JSON.stringify(entry)}, field: () => import(${JSON.stringify(field)}) }`
        : JSON.stringify(entry)
    }).join(', ')}]
`,
  })
}

const hasHubKv = (nuxt: Nuxt) => !!(nuxt.options as { hub?: { kv?: unknown } }).hub?.kv

// Defaults of `settings.rateLimit`; `0` turns one limit off, `false` all of them. Off under `nuxt dev`.
function resolveRateLimit(option: AuthSettings['rateLimit'], dev: boolean) {
  const limits = typeof option === 'object' ? option : {}
  return {
    enabled: option !== false && !dev,
    windowSeconds: limits.windowSeconds ?? 900,
    login: limits.login ?? 10,
    loginIp: limits.loginIp ?? 100,
    requests: limits.requests ?? 30,
    ipHeader: limits.ipHeader ?? '',
    xForwardedFor: limits.xForwardedFor === true,
  }
}

/** How long a cookie session lasts by default, in seconds (`settings.session.maxAge`): 30 days. */
const DEFAULT_SESSION_MAX_AGE = 30 * 24 * 60 * 60
// `settings.inviteTtl`: an invite link staff send when they create a user stays valid for 7 days.
const DEFAULT_INVITE_TTL_SECONDS = 7 * 24 * 60 * 60

// Today's Auth: sign-in on this app's server, a nuxt-auth-utils cookie session, the database tables and routes.
function setupServerMode(options: ModuleOptions, nuxt: Nuxt, resolver: ReturnType<typeof createResolver>) {
  const settings = options.settings ?? {}
  const withPassword = settings.password !== false
  const withPasswordReset = withPassword && settings.passwordReset !== false
  const withWebAuthn = settings.webAuthn === true
  // nuxt-auth-utils only auto-imports `useWebAuthn` with passkeys on; callers check `webAuthn` first.
  addOptionalImports(nuxt, '#auth/webauthn', [{
    name: 'useWebAuthn',
    available: () => withWebAuthn,
    fallback: `() => { throw new Error('[@frigear-nu/auth] Passkeys are off (\`authentication.settings.webAuthn\`)') }`,
    fallbackType: '(...args: unknown[]) => never',
  }])
  const withMagicLink = !!settings.magicLink
  const withVerifyEmail = withPassword && settings.verifyEmail === true
  // Providers listed in settings; the others turn on through their nuxt-auth-utils env vars (`#auth/oauth` below).
  const oauthSettings = settings.oauth ?? {}
  const oauthProviders: OAuthProvider[] = Object.keys(oauthSettings).filter(provider => oauthSettings[provider] !== false)
  const withApiTokens = options.apiTokens !== false
  const apiTokenPrefix = (typeof options.apiTokens === 'object' ? options.apiTokens.prefix : undefined) ?? USER_TOKEN_PREFIX
  // No `.`, so a user token can never be mistaken for a JWT.
  if (!/^[\w-]+$/.test(apiTokenPrefix)) {
    throw new Error(`[@frigear-nu/auth] \`apiTokens.prefix\` must be letters, digits, \`_\` or \`-\`, got ${JSON.stringify(apiTokenPrefix)}.`)
  }
  if (!withWebAuthn) {
    nuxt.options.auth ||= {}
    nuxt.options.auth.webAuthn = false
  }
  else {
    // `@simplewebauthn/server` 13 loads `@peculiar/x509`, whose tsyringe throws at import without the
    // `reflect-metadata` polyfill. x509 imports it for its side effect only, and Nitro tree-shakes side effects of
    // modules not listed in `moduleSideEffects`, so the server bundle would crash on startup (Cloudflare Workers).
    // Nitro v3 has no `moduleSideEffects` (Nuxt warns about it) and keeps the side effects of such imports.
    if (getNitroVersion(nuxt) !== 3) {
      nuxt.options.nitro.moduleSideEffects ||= []
      if (!nuxt.options.nitro.moduleSideEffects.includes('reflect-metadata/')) {
        nuxt.options.nitro.moduleSideEffects.push('reflect-metadata/')
      }
    }
  }

  // Each table exists only when the feature owning it is enabled. Verification emails are magic links too.
  const tables = ['authUserTokens']
  if (withWebAuthn) tables.push('userCredentials')
  if (withPasswordReset) tables.push('passwordResets')
  if (withMagicLink || withVerifyEmail) tables.push('magicLinks')
  // OAuth tokens are kept only for providers that ask for it (`oauth.<provider>.keepTokens`).
  const keepsTokens = (provider: string) => {
    const providerOptions = oauthSettings[provider]
    return typeof providerOptions === 'object' && providerOptions.keepTokens === true
  }
  const keepsOAuthTokens = oauthProviders.some(keepsTokens)
  if (keepsOAuthTokens) tables.push('authOAuthTokens')
  // "Log in with frigear.nu" in the system browser while the window waits (`oauth.frigear.handoff`, desktop apps).
  const frigearOptions = oauthSettings.frigear
  const withFrigearHandoff = oauthProviders.includes('frigear') && typeof frigearOptions === 'object' && frigearOptions.handoff === true
  if (withFrigearHandoff) tables.push('authFrigearHandoffs')

  registerDatabaseTable(nuxt, {
    name: tables,
    resolver,
    schema: dialect => `./runtime/db/schema.${dialect}`,
  })

  // Credential columns on the `users` table owned by `@frigear-nu/users` (ignored when that module is absent).
  extendDatabaseTable(nuxt, {
    resolver,
    file: dialect => `./runtime/db/users.${dialect}`,
  })

  // Demo data (development and seed-enabled preview builds): the shared password and verified emails of the seeded
  // users, the `seed:run` permission the admin's seed routes check, and `authSeedPassword()` to show a derived
  // password once. None of it exists in other builds.
  registerSeed(nuxt, resolver.resolve('./runtime/server/seed'))
  if (isSeedEnabled(nuxt)) {
    registerAccess(nuxt, seedAccess)
    addServerImports([{ name: 'authSeedPassword', from: resolver.resolve('./runtime/server/seed-password') }])
  }

  // Cookie sessions end `maxAge` seconds after sign-in, however active the user is: the cookie gets that `Max-Age`, and
  // `resolveAuthSession` refuses a session whose `signedInAt` (stamped by `startAuthSession`) is older, since Nuxt's
  // `useSession` reseals with a fresh ttl on every write. The host's own `runtimeConfig.session.maxAge` wins;
  // nuxt-auth-utils merges its defaults over what is set here.
  const withSession = nuxt.options.runtimeConfig as { session?: { maxAge?: number, password?: string, cookie?: { secure?: boolean } } }
  const sessionConfig = withSession.session ??= {}
  sessionConfig.maxAge ??= settings.session?.maxAge === false ? 0 : (settings.session?.maxAge ?? DEFAULT_SESSION_MAX_AGE)
  // nuxt-auth-utils 0.6 seals sessions with `appSecret` and no longer declares `session.password`. Kept OAuth tokens
  // still try it before the key derived from `NUXT_APP_SECRET` (rows sealed with it stay readable), and Nuxt only lets
  // `NUXT_SESSION_PASSWORD` override a key declared at build time.
  sessionConfig.password ??= ''
  // Plain http under `nuxt dev`: no `Secure` cookie, which Safari drops on localhost (`applyDevSessionCookie`).
  applyDevSessionCookie(sessionConfig, nuxt.options.dev)

  const magicLinkSettings = typeof settings.magicLink === 'object' ? settings.magicLink : {}
  nuxt.options.runtimeConfig.authentication = {
    tokenTtlDays: options.tokenTtlDays ?? null,
    apiTokenPrefix,
    revokeTokensOnReset: (typeof options.apiTokens === 'object' ? options.apiTokens.revokeOnReset : undefined) !== false,
    magicLinkSignUp: magicLinkSettings.signUp === true,
    magicLinkCooldown: magicLinkSettings.cooldown ?? 60,
    inviteTtl: settings.inviteTtl && settings.inviteTtl > 0 ? Math.floor(settings.inviteTtl) : DEFAULT_INVITE_TTL_SECONDS,
    trustRequestOrigin: settings.trustRequestOrigin === true,
    passwordResetCooldown: (typeof settings.passwordReset === 'object' ? settings.passwordReset.cooldown : undefined) ?? 60,
    rateLimit: resolveRateLimit(settings.rateLimit, nuxt.options.dev),
  }
  // The limits count in KV (NuxtHub `hub.kv`); without it they are off, which the host should know about.
  addServerTemplate({
    filename: '#auth/rate-limit-kv',
    getContents: () => hasHubKv(nuxt) ? `export { kv } from '@nuxthub/kv'` : 'export const kv = undefined',
  })
  nuxt.hook('modules:done', () => {
    if (settings.rateLimit !== false && !nuxt.options.dev && !nuxt.options._prepare && !hasHubKv(nuxt)) {
      useLogger('auth').warn('Sign-in throttling (`authentication.settings.rateLimit`) needs NuxtHub KV: set `hub.kv` to turn it on, or `rateLimit: false` to silence this.')
    }
  })
  // Where emailed links point (`authSiteOrigin`); `NUXT_PUBLIC_SITE_URL` sets it at runtime.
  const publicConfig = nuxt.options.runtimeConfig.public as { siteUrl?: string }
  publicConfig.siteUrl ||= settings.siteUrl || process.env.NUXT_SITE_URL || ''
  addNitroPlugin(resolver.resolve('./runtime/server/plugins/site-url'))
  // `/api/_auth/session` answers the user as `getAuth` sees them: fresh from the store, or signed out.
  addNitroPlugin(resolver.resolve('./runtime/server/plugins/session-fetch'))

  // The server half both server and resource mode have, with the built-in user-token resolver.
  setupServerHalf(options, nuxt, resolver, withApiTokens
    ? [{
        name: 'user-token',
        prefix: apiTokenPrefix,
        order: 50,
        resolver: resolver.resolve('./runtime/server/resolvers/user-token'),
      }]
    : [])

  // OAuth sign-in reuses nuxt-auth-utils' handlers: each `defineOAuth<Provider>EventHandler` it auto-imports is a
  // provider here, loaded on first use and keyed like its `runtimeConfig.oauth` block, so its env vars turn it on.
  let nitroInstance: Nitro | undefined
  let nitroImports: NitroConfig['imports']
  nuxt.hook('nitro:init', (nitro) => {
    nitroInstance = nitro
  })
  nuxt.hook('nitro:config', (config) => {
    nitroImports = config.imports
  })
  addServerTemplate({
    filename: '#auth/oauth',
    getContents: async () => {
      const configKeys = Object.keys((nuxt.options.runtimeConfig as { oauth?: Record<string, unknown> }).oauth ?? {})
      const keyOf = (name: string) => configKeys.find(key => key.toLowerCase() === name.toLowerCase()) ?? lowerFirst(name)
      // Nitro v2 exposes its unimport context; on Nitro v3 Nuxt owns the server auto-imports, so read the dirs.
      const imports = nitroInstance?.unimport
        ? await nitroInstance.unimport.getImports()
        : await scanOAuthHandlerExports((nitroImports ? nitroImports.dirs ?? [] : []).filter(dir => typeof dir === 'string'))
      const handlers = imports.flatMap(({ name, as, from }) => {
        const provider = /^defineOAuth(\w+)EventHandler$/.exec(as ?? name)?.[1]
        return provider ? [`${JSON.stringify(keyOf(provider))}: () => import(${JSON.stringify(from)}).then(m => m[${JSON.stringify(name)}])`] : []
      })
      const providerSettings = Object.fromEntries(Object.entries(oauthSettings)
        .map(([provider, value]) => [keyOf(provider), value === true ? {} : value]))
      return [
        `export const handlers = { ${handlers.join(', ')} }`,
        `export const settings = ${JSON.stringify(providerSettings)}`,
      ].join('\n')
    },
  })

  // The emails this module sends, as templates @frigear-nu/email-templates renders when installed.
  nuxt.hook('notify:email:templates', sources => sources.push({ dir: resolver.resolve('./runtime/emails') }))
  inlineModuleRuntime(nuxt, resolver)

  // Every route of the module, read off one table (paths relative to `/api/auth`; `authApi` in
  // `runtime/utils/api.ts` builds them for clients). The h3 router prefers static segments, so the static
  // `/api/auth/*` routes win over `:provider` whatever their order; `:provider` is still listed last.
  const routes: ModuleRoute[] = [
    { method: 'post', path: 'logout', file: 'session/logout.post' },
    { method: 'get', path: 'scopes', file: 'scopes.get' },
    { method: 'get', path: 'me/access', file: 'me/access.get' },
  ]
  // The `authUserTokens` table stays registered when tokens are off: removing a user still clears its rows.
  if (withApiTokens) {
    routes.push(
      { method: 'get', path: 'me/tokens', file: 'me/tokens.get' },
      { method: 'post', path: 'me/tokens', file: 'me/tokens.post' },
      { method: 'delete', path: 'me/tokens/:id', file: 'me/token.delete' },
    )
  }
  if (withPassword) {
    routes.push(
      { method: 'post', path: 'login', file: 'session/login.post' },
      { method: 'post', path: 'register', file: 'session/register.post' },
    )
  }
  if (withPasswordReset) {
    routes.push(
      { method: 'post', path: 'forgot-password', file: 'session/forgot-password.post' },
      { method: 'post', path: 'reset-password', file: 'session/reset-password.post' },
    )
  }
  // The emailed link opens the `/auth/magic-link` page (below); its button signs in through this POST, so a GET
  // (a mail scanner, a link preview) never uses a link up.
  if (withMagicLink || withVerifyEmail) routes.push({ method: 'post', path: 'magic-link/confirm', file: 'session/magic-link-confirm.post' })
  if (withMagicLink) routes.push({ method: 'post', path: 'magic-link', file: 'session/magic-link.post' })
  if (withWebAuthn) {
    routes.push(
      { method: 'post', path: 'webauthn/register', file: 'webauthn/register.post' },
      { method: 'post', path: 'webauthn/authenticate', file: 'webauthn/authenticate.post' },
      { method: 'get', path: 'me/passkeys', file: 'me/passkeys.get' },
      { method: 'delete', path: 'me/passkeys/:id', file: 'me/passkey.delete' },
    )
  }
  routes.push({ method: 'get', path: 'providers', file: 'oauth/providers.get' })
  // The IdP redirects the browser back to `/auth/frigear` (its registered redirect URI, a navigation), so it is
  // not under `/api` and never moves.
  if (oauthProviders.includes('frigear')) {
    routes.push(
      { method: 'get', path: '/auth/frigear', file: 'oauth/frigear.get' },
      { method: 'get', path: 'frigear-status', file: 'oauth/frigear-status.get' },
    )
  }
  // The browser handoff: the window starts an attempt, polls it and collects the session (or cancels).
  if (withFrigearHandoff) {
    routes.push(
      { method: 'post', path: 'frigear/handoffs', file: 'oauth/frigear-handoffs.post' },
      { method: 'get', path: 'frigear/handoffs/:id', file: 'oauth/frigear-handoff.get' },
      { method: 'post', path: 'frigear/handoffs/:id/complete', file: 'oauth/frigear-handoff-complete.post' },
      { method: 'delete', path: 'frigear/handoffs/:id', file: 'oauth/frigear-handoff.delete' },
    )
  }
  // Every nuxt-auth-utils provider, answering 404 until it is configured (decided per request, credentials are
  // runtime secrets). It is also each provider's registered callback URL, so the path never moves.
  routes.push({ method: 'get', path: ':provider', file: 'oauth/provider.get' })
  addModuleRoutes(resolver, routes, { base: '/api/auth' })

  addImports([
    'useLogin',
    'useMagicLink',
    'usePasskeys',
    'usePasswordReset',
    'useRegistration',
    'useAuthPages',
    'useAfterLogin',
    'useFrigearHandoff',
    // The client API both modes share (client mode registers its own).
    'useAuth',
    'useApi',
  ].map(name => ({ name, from: resolver.resolve(`./runtime/app/composables/${name}`) })))
  addPlugin(resolver.resolve('./runtime/app/plugins/api'))
  // The seam a desktop shell plugs into to open frigear.nu in the system browser (`oauth.frigear.handoff`).
  addTypeTemplate({
    filename: 'types/auth-frigear-handoff.d.ts',
    getContents: () => `declare module '#app' {
  interface RuntimeNuxtHooks {
    /**
     * "Log in with frigear.nu" hands off to the system browser: open \`ctx.url\` outside the window and set
     * \`ctx.handled = true\`; otherwise it opens with \`window.open(url, '_blank')\`.
     */
    'auth:frigear:open': (ctx: import(${JSON.stringify(resolver.resolve('./types'))}).FrigearHandoffOpenContext) => void | Promise<void>
  }
}

export {}
`,
  }, { nuxt: true })

  // Login/register pages are opt-in (`settings.pages.login`/`settings.pages.register`) rather than enabled by
  // default, since they require `@nuxt/ui` to be installed in the consuming app.
  const loginPath = withPassword || oauthProviders.length > 0
    ? resolvePagePath(settings.pages?.login, '/login')
    : undefined
  const registerPath = withPassword ? resolvePagePath(settings.pages?.register, '/register') : undefined
  // An absolute register URL only feeds the login page link; there is no local page to register.
  const localRegisterPath = isExternalUrl(registerPath) ? undefined : registerPath

  addModulePages('@frigear-nu/auth', resolver, [
    { name: 'auth-login', path: loginPath, file: './runtime/app/pages/login.vue' },
    { name: 'auth-register', path: localRegisterPath, file: './runtime/app/pages/register.vue' },
    // The reset link emailed by `/api/auth/forgot-password` points at `/reset-password`.
    { name: 'auth-forgot-password', path: loginPath && withPasswordReset ? '/forgot-password' : undefined, file: './runtime/app/pages/forgot-password.vue' },
    { name: 'auth-reset-password', path: loginPath && withPasswordReset ? '/reset-password' : undefined, file: './runtime/app/pages/reset-password.vue' },
  ])

  // Pages that emailed links open (the magic link here, the email change pages of `@frigear-nu/users`) need
  // `@nuxt/ui`, which may be installed by another module, so this is decided once every module is set up.
  nuxt.hook('modules:done', () => {
    const withUi = hasNuxtModule('@nuxt/ui', nuxt)
    if (loginPath || localRegisterPath || withUi) {
      addComponent({ name: 'AuthCard', filePath: resolver.resolve('./runtime/app/components/AuthCard.vue') })
    }
    // The grant list editor (`<GrantsEditor v-model="grants" />`) is built from Nuxt UI components.
    if (withUi) addComponent({ name: 'GrantsEditor', filePath: resolver.resolve('./runtime/app/components/GrantsEditor.vue') })
    if (!withMagicLink && !withVerifyEmail) return
    if (!withUi) {
      console.warn('[@frigear-nu/auth] Magic links / email verification are on, but `@nuxt/ui` is not installed: add your own page at `/auth/magic-link` that posts the `code` to `/api/auth/magic-link/confirm`.')
      return
    }
    addModulePages('@frigear-nu/auth', resolver, [
      { name: 'auth-magic-link', path: '/auth/magic-link', file: './runtime/app/pages/magic-link.vue' },
    ])
  })

  // frigear.nu SSO: the route is always registered when enabled in settings and decides at request time
  // (`previewDeployment` / `frigear.sso`). The button flag is a build time default, overridable through
  // `NUXT_PUBLIC_AUTHENTICATION_FRIGEAR_SSO`.
  const runtimeConfig = nuxt.options.runtimeConfig
  runtimeConfig.authTokensKey ??= ''
  runtimeConfig.frigear = {
    forceId: false,
    keepTokens: keepsTokens('frigear'),
    roleMap: {},
    defaultRole: 'user',
    ...runtimeConfig.frigear,
    sso: { url: '', clientId: '', clientSecret: '', scopes: 'openid profile email', stepUpScopes: '', ...runtimeConfig.frigear?.sso },
    // `enabled` follows the build (the table and routes exist only then); `returnUrl` is a runtime value.
    handoff: { returnUrl: '', ...runtimeConfig.frigear?.handoff, enabled: withFrigearHandoff },
  }
  const frigearSso = runtimeConfig.frigear.sso!
  // A client id is enough: without a secret the login is a public client (PKCE).
  const frigearSsoEnabled = oauthProviders.includes('frigear')
    && (runtimeConfig.previewDeployment === true || !!frigearSso.clientId)
  if (oauthProviders.includes('frigear')) {
    addPlugin({ src: resolver.resolve('./runtime/app/plugins/frigear-color-mode.client'), mode: 'client' })
    // The app's locales, read once every module had the chance to add some. With i18n, the `locale` claim switches the
    // site's language once per login, like the colour mode.
    nuxt.hook('modules:done', () => {
      runtimeConfig.frigear!.i18n = readLocaleRouting(nuxt)
      if (hasNuxtModule('@nuxtjs/i18n', nuxt)) {
        addPlugin({ src: resolver.resolve('./runtime/app/plugins/frigear-locale.client'), mode: 'client' })
      }
    })
    const roleMap = runtimeConfig.frigear.roleMap
    if (runtimeConfig.frigear.syncRole === true && !(typeof roleMap === 'string' ? roleMap.trim() : Object.keys(roleMap ?? {}).length)) {
      useLogger('auth').warn('`runtimeConfig.frigear.syncRole` is on, but `frigear.roleMap` maps no role: no role is synced from frigear.nu. Map the frigear.nu roles to local ones (`NUXT_FRIGEAR_ROLE_MAP`).')
    }
  }

  // Housekeeping for the single-use tokens (`auth:clear-expired-tokens`); the cron is opt-out.
  if (withMagicLink || withVerifyEmail || withPasswordReset) {
    nuxt.hook('nitro:config', (nitroConfig) => {
      nitroConfig.experimental ||= {}
      nitroConfig.experimental.tasks = true
      nitroConfig.tasks ||= {}
      nitroConfig.tasks['auth:clear-expired-tokens'] = {
        handler: resolver.resolve('./runtime/server/tasks/clear-expired-tokens'),
        description: 'Remove expired magic links and password resets.',
      }
      if (settings.cleanup !== false) {
        const cron = settings.cleanup ?? '0 3 * * *'
        nitroConfig.scheduledTasks ||= {}
        const existing = nitroConfig.scheduledTasks[cron]
        nitroConfig.scheduledTasks[cron] = [...(Array.isArray(existing) ? existing : existing ? [existing] : []), 'auth:clear-expired-tokens']
      }
    })
  }

  addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus'), menu: 'account.dropdown' })

  nuxt.options.runtimeConfig.public.authentication = {
    mode: 'server',
    password: withPassword,
    passwordReset: withPasswordReset,
    webAuthn: withWebAuthn,
    magicLink: withMagicLink,
    verifyEmail: withVerifyEmail,
    oauth: oauthProviders,
    apiTokens: withApiTokens,
    frigearSso: frigearSsoEnabled,
    frigearHandoff: withFrigearHandoff,
    pages: { login: loginPath, register: registerPath },
    afterLogin: resolveAfterLogin(settings.afterLogin),
    publicPaths: serverPublicPaths({ loginPath, registerPath: localRegisterPath, withPasswordReset }),
  }
}

/**
 * The server half of server and resource mode: the bearer resolvers (`builtInResolvers` first, then `auth:resolvers`),
 * access control, the user store, the session mapper, grants, and Auth's server utils and middleware. Sign-in, sessions
 * and the routes are each mode's own.
 */
function setupServerHalf(options: ModuleOptions, nuxt: Nuxt, resolver: ReturnType<typeof createResolver>, builtInResolvers: AuthResolverDefinition[]) {
  const settings = options.settings ?? {}
  // Bearer resolvers: the built-in ones (server mode: user tokens) plus whatever other modules register.
  addServerTemplate({
    filename: '#auth/resolvers',
    getContents: async () => {
      const registered: AuthResolverDefinition[] = [...builtInResolvers]
      await nuxt.callHook('auth:resolvers', registered)
      return [
        ...registered.map((definition, index) => `import resolve${index} from ${JSON.stringify(definition.resolver)}`),
        `export const resolvers = [${registered.map((definition, index) => `{ name: ${JSON.stringify(definition.name)}, prefix: ${JSON.stringify(definition.prefix)}, jwt: ${definition.jwt === true}, order: ${definition.order ?? 100}, resolve: resolve${index} }`).join(', ')}]`,
      ].join('\n')
    },
  })

  // Access control: every module's permissions, roles, requirements and policies, compiled once every module ran.
  setupAccessControl(options, nuxt, resolver)

  // Where users are read and written (provided by `@frigear-nu/users`, overridable by the host).
  addServerTemplate({
    filename: '#auth/user-store',
    getContents: async () => {
      const registration: AuthUserStoreRegistration = {}
      await nuxt.callHook('auth:user-store', registration)
      const path = options.userStore
        ? await resolver.resolvePath(options.userStore, { cwd: nuxt.options.rootDir })
        : registration.path
      // `configured`: without a store there is nothing to check a session against, so `getAuth` keeps its snapshot.
      if (path) return `export { default } from ${JSON.stringify(path)}\nexport const configured = true`
      const missing = `() => { throw new Error('[auth] No user store: install @frigear-nu/users or set authentication.userStore.') }`
      return `export default { findById: async () => null, findByEmail: async () => null, create: ${missing}, update: ${missing}, remove: ${missing}, changeId: ${missing} }\nexport const configured = false`
    },
  })

  // Session enrichment: the modules' session user filters (`addSessionUserFilter`), then the host's mapper (or a
  // pass-through default), composed into one function routes can import statically.
  addServerTemplate({
    filename: '#auth/session-mapper',
    getContents: async () => {
      const filters: SessionUserFilterRegistration[] = []
      await nuxt.callHook('auth:session-filters', filters)
      const mapperPath = settings.session?.mapper
        ? await resolver.resolvePath(settings.session.mapper, { cwd: nuxt.options.rootDir })
        : undefined
      return sessionMapperContents(filters.map(filter => filter.path), mapperPath)
    },
  })

  addTypeTemplate({
    filename: 'types/auth-virtual.d.ts',
    getContents: () => `declare module '#auth/resolvers' {
  export const resolvers: Array<{
    name: string
    prefix?: string
    jwt?: boolean
    order?: number
    resolve: import('${resolver.resolve('./types')}').AuthResolverFn
  }>
}
declare module '#auth/route-rules' {
  /** The access keys of \`routeRules\` (\`permission\`, \`authenticated\`, \`guest\`), by pattern. */
  export const rules: Record<string, import('${resolver.resolve('./runtime/utils/route-rules')}').AccessRouteRule>
  /** Auth's own entry points, exempt from less specific rules. */
  export const exempt: string[]
}
declare module '#auth/permissions' {
  /** Every registered permission (\`addPermission\`), with its aliases. */
  export const registry: import('${resolver.resolve('./runtime/utils/permissions')}').PermissionRegistry
  /** Named scopes (\`addScope\`): groups of permissions a credential can be given under one name. */
  export const namedScopes: import('${resolver.resolve('./runtime/utils/permissions')}').NamedScopes
}
declare module '#auth/roles' {
  /** The compiled roles (\`addRole\`, \`authorization.roles\`), \`defaultRoles\` and \`auto\` roles. */
  export const table: import('${resolver.resolve('./runtime/utils/permissions')}').RoleTable
  /** Role requirements by name (\`addRoleRequirement\`). */
  export const requirements: Record<string, import('${resolver.resolve('./runtime/types')}').AuthRoleRequirement>
  /** Where assigned roles are stored (\`setRoleProvider\`); a no-op provider when none is registered. */
  export const provider: import('${resolver.resolve('./runtime/types')}').AuthRoleProvider
  /** Whether a role provider is registered. */
  export const hasProvider: boolean
}
declare module '#auth/policies' {
  type Policy = import('${resolver.resolve('./runtime/utils/permissions')}').PolicyDefinition<any, any, any, any> | import('${resolver.resolve('./runtime/utils/permissions')}').SharedPolicyDefinition<any, any>
  /** Every policy (\`addPolicies\`), module policies before the host's. */
  export const policies: Policy[]
}
declare module '#auth-utils' {
  interface UserSession {
    /** When the session was signed in (epoch milliseconds, \`startAuthSession\`); its lifetime runs from here. */
    signedInAt?: number
  }
}
declare module '#auth/user-store' {
  const store: import('${resolver.resolve('./runtime/types')}').AuthUserStore
  export default store
  /** \`false\` when no store is registered (neither \`@frigear-nu/users\` nor \`authentication.userStore\`). */
  export const configured: boolean
}
declare module '#auth/rate-limit-kv' {
  export const kv: {
    get<T>(key: string): Promise<T | null>
    set(key: string, value: unknown, options?: { ttl?: number }): Promise<void>
  } | undefined
}
declare module '#auth/session-mapper' {
  /** The session cookie's user: the session user filters, then the host's \`session.mapper\`. */
  const mapSessionUser: (user: Record<string, unknown>) => Record<string, unknown>
  export default mapSessionUser
  /** The request's user: the host's \`session.mapper\` only, so it keeps the fields the filters drop. */
  export const mapPrincipalUser: (user: Record<string, unknown>) => Record<string, unknown>
}
declare module '#auth/oauth' {
  type OAuthHandlerOptions = {
    config?: Record<string, unknown>
    onSuccess: (event: import('h3').H3Event, result: { user: Record<string, unknown> }) => unknown
  }
  export const handlers: Record<string, () => Promise<(options: OAuthHandlerOptions) => import('h3').EventHandler>>
  export const settings: Record<string, false | import('${resolver.resolve('./types')}').OAuthProviderOptions>
}
export {}
`,
  }, { nitro: true, nuxt: true })

  // The runtime hooks again, generated: Nitro's server tsconfig does not load module types, so without this an app's
  // `nitro.hooks.hook('authorization:roles', ...)` does not typecheck.
  addTypeTemplate({
    filename: 'types/auth-hooks.d.ts',
    getContents: () => `declare module 'nitropack/types' {
  interface NitroRuntimeHooks {
    'authorization:before': (ctx: import('${resolver.resolve('./runtime/types')}').AuthorizationBeforeContext) => void | Promise<void>
    'authorization:roles': (ctx: import('${resolver.resolve('./runtime/types')}').AuthorizationRolesContext) => void | Promise<void>
    'auth:email': (ctx: import('${resolver.resolve('./runtime/server/utils/auth-email')}').AuthEmailContext) => void | Promise<void>
    'auth:credentials:changed': (ctx: import('${resolver.resolve('./runtime/server/utils/credentials')}').AuthCredentialsChangedContext) => void | Promise<void>
    'auth:user:created': (ctx: import('${resolver.resolve('./runtime/server/utils/user-created')}').AuthUserCreatedContext) => void | Promise<void>
    'auth:frigear:login': (ctx: import('${resolver.resolve('./runtime/server/utils/frigear-login')}').FrigearLoginContext) => void | Promise<void>
  }
}
export {}
`,
  }, { nitro: true, nuxt: true })

  addServerImportsDir(resolver.resolve('./runtime/server/utils'))
  setupGrants(nuxt, resolver)

  addServerHandler({
    middleware: true,
    handler: resolver.resolve('./runtime/server/middleware/auth'),
  })
}

/** Auth's anonymous API entry points: every handler there checks the caller itself. */
const AUTH_API_EXEMPT = ['/api/auth/**', '/api/_auth/**']

/** Route-rule guard keys of earlier releases (`@frigear-nu/authorization`), replaced by `permission`. */
const LEGACY_ROUTE_RULE_KEYS = ['roles', 'ability', 'scopes'] as const

/** An access-control registry before (or without) a successful compile: nothing registered, so every check denies. */
const EMPTY_ACCESS: CompiledAccess = {
  registry: { permissions: {}, aliases: {} },
  roles: { roles: {}, defaultRoles: [], autoRoles: [] },
  namedScopes: {},
  warnings: [],
  errors: [],
}

/** `import * as` every policy file and export their policy definitions as `policies`, module policies before the host's. */
function policyModule(files: PolicyFileRegistration[]) {
  const ordered = [...files.filter(file => !file.host), ...files.filter(file => file.host)]
  return [
    ...ordered.map((file, index) => `import * as policies${index} from ${JSON.stringify(file.path)}`),
    'const collect = (exports) => Object.values(exports).flatMap(value => Array.isArray(value) ? value : [value])',
    '  .filter(value => value && typeof value === \'object\' && typeof value.permission === \'string\' && typeof value.handler === \'function\')',
    `export const policies = [${ordered.map((_, index) => `...collect(policies${index})`).join(', ')}]`,
  ].join('\n')
}

/** The errors of shared policy files that do not exist or import server code (they are bundled into the app). */
async function sharedPolicyErrors(files: PolicyFileRegistration[]) {
  const errors: string[] = []
  for (const file of files.filter(file => file.shared)) {
    const path = await resolvePath(file.path)
    const source = await readFile(path, 'utf8').catch(() => undefined)
    if (source === undefined) errors.push(`The policy file ${file.path} does not exist.`)
    else errors.push(...sharedPolicyImportErrors(file.path, source))
  }
  return errors
}

/**
 * `#auth/shared-policies`: the shared policies (`addPolicies({ shared: true })`) alone, for the app's `can()`
 * (`@frigear-nu/authorization`). Both modes provide it.
 */
function addSharedPoliciesTemplate(nuxt: Nuxt, resolver: ReturnType<typeof createResolver>, files: () => PolicyFileRegistration[]) {
  const sharedPolicies = addTemplate({
    filename: 'auth/shared-policies.mjs',
    write: true,
    getContents: () => policyModule(files().filter(file => file.shared)),
  })
  nuxt.options.alias['#auth/shared-policies'] = sharedPolicies.dst
  addTemplate({
    filename: 'auth/shared-policies.d.mts',
    write: true,
    getContents: () => `/** The shared policies (\`defineSharedPolicy\`) of every \`addPolicies({ shared: true })\` file. */
export declare const policies: import(${JSON.stringify(resolver.resolve('./runtime/utils/permissions'))}).SharedPolicyDefinition<any, any>[]
`,
  })
}

/**
 * Collects every registration (`addPermission`, `addRole`, `addRoleRequirement`, `addPolicies`, `setRoleProvider`,
 * `setDefaultRoles`, `addScope`) at `modules:done`, compiles
 * them (configuration errors fail the build) and serves the result as `#auth/permissions`, `#auth/roles` and
 * `#auth/policies` (server) and `#auth/shared-policies` (app).
 */
function setupAccessControl(options: ModuleOptions, nuxt: Nuxt, resolver: ReturnType<typeof createResolver>) {
  const logger = useLogger('auth')
  let compiled: CompiledAccess = EMPTY_ACCESS
  let requirementFiles: RoleRequirementRegistration[] = []
  let policyFiles: PolicyFileRegistration[] = []
  let providerPath: string | undefined
  let typedNames: { permissions: string[], roles: string[] } = { permissions: [], roles: [] }

  nuxt.hook('modules:done', async () => {
    const permissions: PermissionDefinition[] = [...(options.permissions ?? [])]
    await nuxt.callHook('auth:permissions', permissions)
    const roles: RoleRegistration[] = []
    await nuxt.callHook('auth:role-definitions', roles)
    const defaultRoles: string[] = []
    await nuxt.callHook('auth:default-roles', defaultRoles)
    const namedScopes: ScopeDefinition[] = []
    await nuxt.callHook('auth:named-scopes', namedScopes)
    requirementFiles = []
    await nuxt.callHook('auth:role-requirements', requirementFiles)
    policyFiles = []
    await nuxt.callHook('auth:policies', policyFiles)
    const provider: RoleProviderRegistration = {}
    await nuxt.callHook('auth:role-provider', provider)
    providerPath = provider.path

    const result = compileAccess({
      permissions,
      roles,
      defaultRoles,
      requirementNames: requirementFiles.map(requirement => requirement.name),
      namedScopes,
      routePermissions: routeRulePermissions(accessRouteRules()),
    })
    // The generated types name what was registered, also when the build fails below (`nuxi prepare` keeps going).
    typedNames = {
      permissions: Object.keys(result.registry.permissions).sort(),
      roles: [...new Set([...roles.map(role => role.name), ...Object.keys(result.roles.roles)])].filter(Boolean).sort(),
    }
    // The removed route-rule guard keys are no longer enforced: a rule still using one would leave its routes open.
    for (const source of [nuxt.options.routeRules, nuxt.options.nitro.routeRules] as Array<Record<string, unknown> | undefined>) {
      for (const [pattern, rule] of Object.entries(source ?? {})) {
        const removed = rule && typeof rule === 'object' ? LEGACY_ROUTE_RULE_KEYS.filter(key => key in rule) : []
        if (removed.length) result.errors.push(`Route rule "${pattern}" uses ${removed.map(key => `\`${key}\``).join(', ')}, which is no longer enforced: use \`permission\`.`)
      }
    }
    const seen = new Set<string>()
    for (const requirement of requirementFiles) {
      if (seen.has(requirement.name)) result.errors.push(`The role requirement "${requirement.name}" is registered twice.`)
      seen.add(requirement.name)
    }
    // Shared policies are bundled into the app (and resource servers): they must not pull in server code.
    result.errors.push(...await sharedPolicyErrors(policyFiles))
    for (const warning of result.warnings) logger.info(warning)
    if (result.errors.length) {
      const message = `[${MODULE_NAME}] Access control is misconfigured:\n- ${result.errors.join('\n- ')}`
      // `nuxi prepare` still generates types, so the errors can be fixed with editor support.
      if (nuxt.options._prepare) {
        logger.warn(message)
        return
      }
      throw new Error(message)
    }
    compiled = result
    await nuxt.callHook('auth:access-compiled', compiled)
  })

  // The access route rules auth enforces on `/api/**`, and auth's own entry points that less specific rules skip.
  const accessRouteRules = () => pickAccessRouteRules(
    nuxt.options.nitro.routeRules as Record<string, unknown> | undefined,
    nuxt.options.routeRules as Record<string, unknown> | undefined,
  )
  addServerTemplate({
    filename: '#auth/route-rules',
    getContents: () => [
      `export const rules = ${JSON.stringify(accessRouteRules())}`,
      `export const exempt = ${JSON.stringify(AUTH_API_EXEMPT)}`,
    ].join('\n'),
  })

  addServerTemplate({
    filename: '#auth/permissions',
    getContents: () => [
      `export const registry = ${JSON.stringify(compiled.registry)}`,
      `export const namedScopes = ${JSON.stringify(compiled.namedScopes)}`,
    ].join('\n'),
  })
  addServerTemplate({
    filename: '#auth/roles',
    getContents: () => {
      const lines = requirementFiles.map((requirement, index) => `import requirement${index} from ${JSON.stringify(requirement.path)}`)
      if (providerPath) lines.push(`import provider from ${JSON.stringify(providerPath)}`)
      else lines.push('const provider = { getAssignedRoles: async () => [], setRoles: async () => {} }')
      lines.push(
        `export const table = ${JSON.stringify(compiled.roles)}`,
        `export const requirements = { ${requirementFiles.map((requirement, index) => `${JSON.stringify(requirement.name)}: requirement${index}`).join(', ')} }`,
        'export { provider }',
        `export const hasProvider = ${!!providerPath}`,
      )
      return lines.join('\n')
    },
  })
  addServerTemplate({ filename: '#auth/policies', getContents: () => policyModule(policyFiles) })
  addSharedPoliciesTemplate(nuxt, resolver, () => policyFiles)

  // `Permission` and `RoleName` (`@frigear-nu/auth/access`) become the registered names in the app, the server and
  // `nuxt.config.ts`, so a misspelled permission fails typecheck. Global interfaces, so every copy of the packages sees them.
  addTypeTemplate({
    filename: 'types/auth-access.d.ts',
    getContents: () => accessTypes(typedNames),
  }, { nuxt: true, nitro: true, node: true, shared: true })

  // A listener of a removed hook (`auth:user-permissions`, `events:authorize`, ...) never runs: say so in development.
  if (nuxt.options.dev) addNitroPlugin(resolver.resolve('./runtime/server/plugins/removed-hooks'))
}

/**
 * The anonymous entry points of server mode, as route patterns: the sign-in pages that are on, `/auth/**` (the magic
 * link page, `/auth/frigear`, the email change pages of `@frigear-nu/users`), Auth's API and nuxt-auth-utils' session
 * endpoint. Every handler under `/api/auth` that needs a user checks it itself.
 */
function serverPublicPaths(input: { loginPath?: string, registerPath?: string, withPasswordReset: boolean }): string[] {
  const pages = [input.loginPath, input.registerPath].filter((path): path is string => isSafeRedirect(path))
  if (input.loginPath && input.withPasswordReset) pages.push('/forgot-password', '/reset-password')
  return [...pages, '/auth/**', '/api/auth/**', '/api/_auth/**']
}

/**
 * Who installs `name`: the app itself, or the modules that list it in their `moduleDependencies` (which may be
 * async). Nuxt keeps no record of who pulled a dependency in, so their dependency functions run once more; this only
 * happens on the way to an error.
 */
async function installedBy(nuxt: Nuxt, name: string): Promise<string> {
  const entryName = (entry: unknown) => typeof entry === 'string' ? entry : Array.isArray(entry) && typeof entry[0] === 'string' ? entry[0] : undefined
  // An app lists it by name, or by a path that resolved to it.
  const own = nuxt.options._installedModules.find(installed => installed.meta?.name === name)?.entryPath
  const listed = nuxt.options.modules.map(entryName).filter((entry): entry is string => !!entry)
  const byApp = listed.some(entry => entry === name || (!!own && own.replace(/\.[cm]?[jt]s$/, '') === entry.replace(/\.[cm]?[jt]s$/, '')))
  const sources = byApp ? ['the app'] : []
  for (const installed of nuxt.options._installedModules) {
    const module = installed.module as { getModuleDependencies?: (nuxt: Nuxt) => unknown }
    const dependencies = await Promise.resolve(module.getModuleDependencies?.(nuxt)).catch(() => undefined)
    if (dependencies && typeof dependencies === 'object' && name in dependencies && installed.meta?.name) sources.push(installed.meta.name)
  }
  return sources.length ? sources.join(', ') : 'another module'
}

// A public OAuth client (PKCE) for SPAs and Capacitor apps: no server, no database. The tokens live in the browser
// or the Keychain, so the app renders on the client only. Resource mode runs this too (`mode: 'resource'`), as the
// client half next to its server half: the app's own origin then also gets the token.
function setupClientMode(options: ModuleOptions, nuxt: Nuxt, resolver: ReturnType<typeof createResolver>, mode: 'client' | 'resource' = 'client') {
  const logger = useLogger('auth')
  const resource = mode === 'resource'
  const modeName = resource ? 'Resource mode' : 'Client mode'
  const client = options.client ?? {}
  const settings = options.settings ?? {}
  const prepare = !!nuxt.options._prepare
  if (!resource) inlineModuleRuntime(nuxt, resolver)
  registerTailwindSource(nuxt, resolver.resolve('./runtime/client/app'))

  // A server render would always be signed out and never match the hydrated page.
  if (nuxt.options._layers.some(layer => (layer.config as { ssr?: unknown }).ssr === true)) {
    throw new Error(`[${MODULE_NAME}] ${modeName} renders on the client only: remove \`ssr: true\` (the tokens live in the browser or the Keychain).`)
  }
  nuxt.options.ssr = false

  const scopes = client.scopes ?? ['openid']
  if (!scopes.includes('openid')) {
    throw new Error(`[${MODULE_NAME}] \`authentication.client.scopes\` must contain \`openid\`: the signed-in user comes from the id_token.`)
  }

  const callbackPath = `/${(client.callbackPath || '/auth/callback').replace(/^\/+/, '')}`
  const nativeRedirectUri = resolveNativeRedirectUri({ ...client.native, callbackPath }) ?? ''
  // The login page is on by default here (the server mode's is opt-in); `false` leaves it to the app.
  const loginPage = resolvePagePath(settings.pages?.login ?? true, '/login')
  const loginPath = client.redirect?.login ?? loginPage ?? '/login'
  const { mode: storage, file: storageFile } = parseStorageOption(client.storage)

  // The host's own `runtimeConfig.public.authentication.client` wins over the module options.
  const defaults: AuthClientPublicConfig = {
    issuer: client.issuer ?? '',
    clientId: client.clientId ?? '',
    scope: scopes.join(' '),
    apiBase: client.apiBase ?? '',
    apiOrigins: client.apiOrigins ?? [],
    // Resource mode has a server of its own that answers `/api/`.
    routeApi: !resource && client.routeApi === true,
    onUnauthorized: client.onUnauthorized ?? 'signOut',
    pendingTtlSeconds: resolvePendingTtlSeconds(client.pendingTtlSeconds),
    redirectUri: client.redirectUri ?? '',
    nativeRedirectUri,
    desktopFlow: client.native?.desktopFlow ?? 'auto',
    callbackPath,
    discovery: client.discovery !== false,
    endpoints: client.endpoints ?? {},
    authorizationParams: client.authorizationParams ?? {},
    storage,
    redirect: {
      login: loginPath,
      // Paths on this site only, like every redirect (`isSafeRedirect`).
      afterLogin: resolveAfterLogin(client.redirect?.afterLogin),
      afterLogout: resolveAfterLogin(client.redirect?.afterLogout),
    },
    rewriteLoopback: client.dev?.rewriteLoopback ?? true,
    // Resource mode: the app's own server is an API too. Its origin (read in the browser, so a port picked at startup
    // works) gets the token, and is `$api`'s base unless `apiBase` is set. Left out in client mode, whose config stays as it was.
    ...(resource ? { sameOrigin: true } : {}),
  }
  // Declared (so `NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_SECRET` maps onto it) only where a secret is allowed: in
  // production a runtime env var would otherwise end up in the bundle's config.
  const secretAllowed = nuxt.options.dev || client.allowClientSecretInBundle === true
  if (secretAllowed) defaults.clientSecret = ''
  const host = (nuxt.options.runtimeConfig.public as { authentication?: { client?: Partial<AuthClientPublicConfig> } }).authentication?.client
  const clientConfig = mergeClientPublicConfig(host, defaults)
  // Undeclared even when the host's own config declares it empty, or a runtime env var would still fill it in.
  if (!secretAllowed && clientConfig.clientSecret === '') delete clientConfig.clientSecret
  // The host's runtime config can replace the scope too (an env override is checked again when the client starts).
  if (!clientConfig.scope.split(/\s+/).includes('openid')) {
    throw new Error(`[${MODULE_NAME}] \`runtimeConfig.public.authentication.client.scope\` must contain \`openid\`: the signed-in user comes from the id_token.`)
  }

  assertNoClientSecretInBundle({
    dev: nuxt.options.dev,
    prepare,
    allow: client.allowClientSecretInBundle === true,
    env: process.env,
    configured: clientConfig.clientSecret,
  })
  // Nuxt only maps `..._CLIENT_CLIENT_SECRET` onto `client.clientSecret` on its own; the shorter name is read too.
  if (secretAllowed && process.env[SECRET_ENV_NAMES[1]] && !clientConfig.clientSecret) clientConfig.clientSecret = process.env[SECRET_ENV_NAMES[1]]

  // Every server feature flag is off, so code that checks them works in every mode.
  nuxt.options.runtimeConfig.public.authentication = {
    mode,
    password: false,
    passwordReset: false,
    webAuthn: false,
    magicLink: false,
    verifyEmail: false,
    oauth: [],
    apiTokens: false,
    frigearSso: false,
    pages: { login: loginPage, register: undefined },
    afterLogin: resolveAfterLogin(clientConfig.redirect.afterLogin),
    // Resource mode: Auth's API too, whose handlers check the caller themselves (as in server mode).
    publicPaths: [...clientPublicPaths({ loginPage, loginPath, callbackPath }), ...(resource ? ['/api/auth/**'] : [])],
    client: clientConfig,
  }

  // Native plugins are optional peers: `#auth/native` only imports the installed ones.
  const installed = (pkg: string) => isPackageInstalled(pkg, nuxt.options.rootDir, nuxt.options.modulesDir)
  const plugins = Object.fromEntries(Object.entries(NATIVE_PLUGIN_PACKAGES).map(([key, [pkg]]) => [key, installed(pkg)])) as Record<NativePluginKey, boolean>
  const tauri = TAURI_PLUGIN_KEYS.some(key => plugins[key])
  const { warning } = checkNativeStorage({
    mode: storage,
    dev: nuxt.options.dev,
    prepare,
    capacitor: installed('@capacitor/core'),
    tauri,
    secureStorage: plugins.secureStorage,
    preferences: plugins.preferences,
  })
  if (warning) logger.warn(warning)
  if (installed('@capacitor/core') && !plugins.browser) logger.warn('`@capacitor/browser` is not installed: a native app signs in by leaving the app for the system browser\'s redirect, which cannot come back. Install it.')
  if (installed('@capacitor/core') && !plugins.app) logger.warn('`@capacitor/app` is not installed: the app cannot receive the OAuth redirect. Install it.')
  if (tauri && !prepare) {
    // In a production build the Tauri app signs in through the system browser and a deep link (`native.desktopFlow`).
    if (!plugins.opener) logger.warn('`@tauri-apps/plugin-opener` is not installed: a Tauri app cannot open the system browser to sign in and falls back to a redirect inside the webview. Install it.')
    if (!plugins.deepLink) logger.warn('`@tauri-apps/plugin-deep-link` is not installed: a Tauri app cannot receive the OAuth redirect and falls back to a redirect inside the webview. Install it.')
    if (!nativeRedirectUri && client.native?.desktopFlow !== 'redirect') logger.warn('Set `authentication.client.native.scheme` (the deep link scheme of the Tauri app): a production build signs in with a custom-scheme redirect URI.')
  }
  const customStorage = storageFile && (isAbsolute(storageFile) || storageFile.startsWith('.') ? resolve(nuxt.options.rootDir, storageFile) : storageFile)

  defineVirtualRegistry(nuxt, {
    filename: 'auth/native.mjs',
    alias: '#auth/native',
    collect: () => ({ installed: plugins, customStorage, helper: resolver.resolve('./runtime/client/capacitor/adapters') }),
    contents: nativeLoaderTemplate,
  })

  // The grant kinds, for the grant list editor (`#auth/grant-fields`) on the pages of modules in a client-only app.
  if (!resource) setupGrants(nuxt, resolver)

  // nuxt-auth-utils is not installed, so `#auth-utils` is the stand-in with the same session types.
  nuxt.options.alias['#auth-utils'] = resolver.resolve('./runtime/client/auth-utils')
  const clientTypes = (file: string) => JSON.stringify(resolver.resolve(`./runtime/client/${file}`))
  // Next to the generated module, so TypeScript reads these types instead of inferring them from the JavaScript.
  addTemplate({
    filename: 'auth/native.d.mts',
    write: true,
    getContents: () => nativeLoaderTypes(clientTypes),
  })
  addTypeTemplate({
    filename: 'types/auth-client.d.ts',
    getContents: () => `import type { IdTokenClaims, OAuthError, SignOutReason } from ${clientTypes('core/index')}

// In client mode \`user.id\` is the issuer's \`sub\`. Module code that runs in both modes treats \`id\` as opaque.
declare module '#auth-utils' {
  interface User {
    id: string
    sub: string
  }
}

declare module '#app' {
  interface RuntimeNuxtHooks {
    /** After a sign-in completed (not when a stored session is restored). */
    'auth:signed-in': (ctx: { user: import('#auth-utils').User, claims: IdTokenClaims }) => void | Promise<void>
    /** After the session ended (\`logout\`, a rejected refresh token, the API refusing the tokens, no identity). */
    'auth:signed-out': (ctx: { reason: SignOutReason }) => void | Promise<void>
    /** When a refresh failed but the session was kept (offline, server error, client misconfigured). */
    'auth:refresh-failed': (ctx: { error: OAuthError }) => void | Promise<void>
    /**
     * When the user could not be read: a stored session without identity (cleared), or a failed \`mapUser\` /
     * userinfo mapping (\`user\` is then the claims mapping).
     */
    'auth:user-failed': (ctx: { error: unknown }) => void | Promise<void>
  }
}

export {}
`,
  }, { nuxt: true })

  // The shared policies (`addPolicies({ shared: true })`: the host's `shared/policies.ts`, modules' own) for the app's
  // `can()` (`@frigear-nu/authorization`). Client mode has no registry or server policies: the issuer's API decides.
  // Resource mode's access control (`setupAccessControl`) provides them.
  if (!resource) {
    let sharedPolicyFiles: PolicyFileRegistration[] = []
    nuxt.hook('modules:done', async () => {
      const files: PolicyFileRegistration[] = []
      await nuxt.callHook('auth:policies', files)
      const errors = await sharedPolicyErrors(files)
      if (errors.length) {
        const message = `[${MODULE_NAME}] Access control is misconfigured:\n- ${errors.join('\n- ')}`
        if (!prepare) throw new Error(message)
        logger.warn(message)
      }
      sharedPolicyFiles = files.filter(file => file.shared)
    })
    addSharedPoliciesTemplate(nuxt, resolver, () => sharedPolicyFiles)
  }

  // The user mapping (`client.mapUser` / `client.userinfo`), imported statically by the client plugin.
  const clientUser = addTemplate({
    filename: 'auth/client-user.mjs',
    write: true,
    getContents: async () => {
      const mapUserPath = client.mapUser ? await resolver.resolvePath(client.mapUser, { cwd: nuxt.options.rootDir }) : undefined
      return [
        mapUserPath ? `export { default as mapUser } from ${JSON.stringify(mapUserPath)}` : 'export const mapUser = null',
        `export const userinfo = ${client.userinfo === true}`,
        '',
      ].join('\n')
    },
  })
  nuxt.options.alias['#auth/client-user'] = clientUser.dst
  addTemplate({
    filename: 'auth/client-user.d.mts',
    write: true,
    getContents: () => `export declare const mapUser: import(${clientTypes('core/types')}).AuthClientMapUser | null
export declare const userinfo: boolean
`,
  })

  addImports([
    { name: 'useAuth', from: resolver.resolve('./runtime/client/app/composables/useAuth') },
    { name: 'useUserSession', from: resolver.resolve('./runtime/client/app/composables/useUserSession') },
    { name: 'useApi', from: resolver.resolve('./runtime/client/app/composables/useApi') },
    { name: 'useAuthPages', from: resolver.resolve('./runtime/app/composables/useAuthPages') },
  ])
  addPlugin({ src: resolver.resolve('./runtime/client/app/plugins/auth.client'), mode: 'client' })
  addPlugin(resolver.resolve('./runtime/client/app/plugins/api'))

  nuxt.hook('modules:done', async () => {
    // With i18n, the app is shown in the user's saved language (the `locale` claim).
    if (hasNuxtModule('@nuxtjs/i18n', nuxt)) {
      addPlugin({ src: resolver.resolve('./runtime/client/app/plugins/locale.client'), mode: 'client' })
    }
    // nuxt-auth-utils needs a server for its session endpoints, Users a database. Resource mode has a server and a
    // database, but no cookie sessions: nuxt-auth-utils would sign people in next to the issuer. In a client-only app
    // (`isClientOnlyApp`, e.g. a mobile app) Users and the modules on it bring only their pages, for a remote API.
    if (resource) {
      if (['nuxt-auth-utils', 'auth-utils'].some(alias => hasNuxtModule(alias, nuxt))) {
        throw new Error(`[${MODULE_NAME}] \`nuxt-auth-utils\` is installed (by ${await installedBy(nuxt, 'nuxt-auth-utils')}), but resource mode has no cookie sessions: people sign in at the issuer. Remove it, or use \`authentication.mode: 'server'\`.`)
      }
    }
    else {
      for (const [name, aliases, reason] of [
        ['nuxt-auth-utils', ['nuxt-auth-utils', 'auth-utils'], 'it needs a server for its session endpoints'],
        ['@frigear-nu/users', ['@frigear-nu/users'], 'it needs a database'],
      ] as const) {
        if (!aliases.some(alias => hasNuxtModule(alias, nuxt))) continue
        if (name === '@frigear-nu/users' && isClientOnlyApp(nuxt)) continue
        throw new Error(`[${MODULE_NAME}] \`${name}\` is installed (by ${await installedBy(nuxt, name)}), but client mode has no server: ${reason}. Remove it, or use \`authentication.mode: 'server'\` (or \`'resource'\` for a server that accepts the issuer's tokens).`)
      }
    }
    // Resource mode's server enforces the `/api/**` rules itself; pages still need Authorization.
    const guarded = findGuardRules(nuxt.options.routeRules as Record<string, unknown>).filter(pattern => !resource || !pattern.startsWith('/api/'))
    if (guarded.length && !hasNuxtModule('@frigear-nu/authorization', nuxt) && !prepare) {
      logger.warn(`\`routeRules\` guard ${guarded.map(pattern => `\`${pattern}\``).join(', ')} (\`authenticated\`, \`guest\`, \`permission\`), but \`@frigear-nu/authorization\` is not installed: nothing checks them. Install it.`)
    }

    // The pages and the button are Nuxt UI components; without it the app brings its own.
    if (!hasNuxtModule('@nuxt/ui', nuxt)) {
      if (nuxt.options.dev && (loginPage || settings.pages?.callback !== false)) {
        logger.info('`@nuxt/ui` is not installed: no login and callback pages. Add your own (`useAuth().login()` / `completeLogin()`).')
      }
      return
    }
    addComponent({ name: 'AuthSignInButton', filePath: resolver.resolve('./runtime/client/app/components/AuthSignInButton.vue') })
    addModulePages(MODULE_NAME, resolver, [
      { name: 'auth-login', path: loginPage, file: './runtime/client/app/pages/login.vue' },
      { name: 'auth-callback', path: settings.pages?.callback === false ? undefined : callbackPath, file: './runtime/client/app/pages/callback.vue' },
    ])
  })
}

const OAUTH_HANDLER_EXPORT = /export\s+(?:async\s+)?(?:function\s+|const\s+)(defineOAuth\w+EventHandler)\b/g
const SCRIPT_FILE = /\.(?:[cm]?js|[cm]?ts)$/

/**
 * The `defineOAuth<Provider>EventHandler` exports of the files in the server auto-import `dirs` (nuxt-auth-utils
 * registers `runtime/server/lib/oauth`), for hosts on Nitro v3, where there is no `nitro.unimport` to ask.
 */
async function scanOAuthHandlerExports(dirs: string[]): Promise<Array<{ name: string, as?: string, from: string }>> {
  const found: Array<{ name: string, from: string }> = []
  for (const dir of dirs.map(dir => dir.replace(/\/\*.*$/, ''))) {
    const files = await readdir(dir).catch(() => [] as string[])
    for (const file of files.filter(file => SCRIPT_FILE.test(file) && !file.endsWith('.d.ts'))) {
      const from = resolve(dir, file)
      const code = await readFile(from, 'utf8').catch(() => '')
      for (const [, name] of code.matchAll(OAUTH_HANDLER_EXPORT)) found.push({ name: name!, from })
    }
  }
  return found
}

/** nuxt-auth-utils' session utils, which resource mode replaces with stand-ins (`runtime/server/no-sessions`). */
const SESSION_UTILS = ['getUserSession', 'setUserSession', 'replaceUserSession', 'clearUserSession', 'requireUserSession']

/**
 * Resource mode: client mode's sign-in at the issuer (PKCE, the Capacitor and Tauri flows) plus a server of its own
 * that accepts the issuer's access tokens as bearer credentials, through a resolver (`@frigear-nu/oauth-resource`). The
 * server half is server mode's (access control, the user store, grants, `authorize`), without nuxt-auth-utils, cookie
 * sessions, the sign-in, session and API token routes, or their tables. `sessionOnly` permissions are never granted.
 */
function setupResourceMode(options: ModuleOptions, nuxt: Nuxt, resolver: ReturnType<typeof createResolver>) {
  const logger = useLogger('auth')
  const settings = options.settings ?? {}

  // Options of sign-in on this server do nothing here: say so rather than ignore them.
  const ignored = [
    options.apiTokens !== undefined && 'apiTokens',
    options.tokenTtlDays != null && 'tokenTtlDays',
    settings.webAuthn === true && 'settings.webAuthn',
    !!settings.magicLink && 'settings.magicLink',
    settings.verifyEmail === true && 'settings.verifyEmail',
    Object.keys(settings.oauth ?? {}).length > 0 && 'settings.oauth',
    settings.session?.maxAge !== undefined && 'settings.session.maxAge',
    !!settings.pages?.register && 'settings.pages.register',
  ].filter((name): name is string => !!name)
  if (ignored.length) {
    logger.warn(`${ignored.map(name => `\`authentication.${name}\``).join(', ')} ${ignored.length > 1 ? 'do' : 'does'} nothing in resource mode: people sign in at the issuer, and there are no cookie sessions or API tokens.`)
  }

  setupClientMode(options, nuxt, resolver, 'resource')
  inlineModuleRuntime(nuxt, resolver)

  // The credential columns on `users` stay, so the users admin (`emailVerifiedAt`, `lastLoginAt`) reads the same
  // table in every mode. No table of its own: user tokens, passkeys and emailed codes belong to sign-in on this server.
  extendDatabaseTable(nuxt, {
    resolver,
    file: dialect => `./runtime/db/users.${dialect}`,
  })

  // Read by the server utils; nothing here signs in, emails links or throttles sign-ins.
  nuxt.options.runtimeConfig.authentication = {
    tokenTtlDays: null,
    apiTokenPrefix: USER_TOKEN_PREFIX,
    revokeTokensOnReset: false,
    magicLinkSignUp: false,
    magicLinkCooldown: 60,
    inviteTtl: DEFAULT_INVITE_TTL_SECONDS,
    trustRequestOrigin: settings.trustRequestOrigin === true,
    passwordResetCooldown: 60,
    rateLimit: resolveRateLimit(false, nuxt.options.dev),
  }
  addServerTemplate({ filename: '#auth/rate-limit-kv', getContents: () => 'export const kv = undefined' })
  addServerTemplate({ filename: '#auth/oauth', getContents: () => 'export const handlers = {}\nexport const settings = {}' })
  addServerImports(SESSION_UTILS.map(name => ({ name, from: resolver.resolve('./runtime/server/no-sessions') })))

  // No built-in resolver: user tokens need the `auth_user_tokens` table. The issuer's tokens come in through a module's.
  setupServerHalf(options, nuxt, resolver, [])

  // What the app's own UI reads (`useAuthorization`), with the issuer's access token.
  addModuleRoutes(resolver, [
    { method: 'get', path: 'me/access', file: 'me/access.get' },
  ], { base: '/api/auth' })

  // Without a resolver nobody can ever be authenticated: every guarded route would answer 401, which looks like a token
  // problem at runtime. Fail the build instead (`nuxi prepare` only warns, so types still generate).
  nuxt.hook('modules:done', async () => {
    const registered: AuthResolverDefinition[] = []
    await nuxt.callHook('auth:resolvers', registered)
    if (registered.length) return
    const message = `[${MODULE_NAME}] Resource mode authenticates every request with a bearer token resolver, and none is registered: install \`@frigear-nu/oauth-resource\` (the issuer's access tokens), or register one with \`addAuthResolver\`.`
    if (nuxt.options._prepare) logger.warn(message)
    else throw new Error(message)
  })

  // Every credential is a bearer token, so a session-only permission is never granted (403 `session_required`).
  nuxt.hook('auth:access-compiled', (access) => {
    const sessionOnly = Object.values(access.registry.permissions).filter(permission => permission.sessionOnly).map(permission => permission.name)
    if (sessionOnly.length && nuxt.options.dev) {
      logger.info(`Resource mode has no cookie sessions, so these session-only permissions are never granted: ${sessionOnly.join(', ')}.`)
    }
  })
}
