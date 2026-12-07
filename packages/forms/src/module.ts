import {
  addComponent,
  addComponentsDir,
  addImports,
  addServerImportsDir,
  addNitroPlugin,
  addServerTemplate,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
} from '@nuxt/kit'
import {
  registerDatabaseTable,
  registerLocales,
  registerModule,
  registerTailwindSource,
  resolvePagePath,
  addModulePages,
  addOptionalMenuSource,
  inlineModuleRuntime,
  addModuleRoutes,
  isClientOnlyApp,
  registerActions,
  serverModuleDependencies,
} from '@frigear-nu/module-kit/utils'
import { adminRoute, extendAdminAttention, extendAdminDashboard } from '@frigear-nu/admin/utils'
import { registerAccess } from '@frigear-nu/auth/utils'
import { formsAccess } from './runtime/access'
import { parseFormDefinition } from './runtime/utils/definition'
import { addMcpDefinitions } from '@frigear-nu/mcp/utils'
import type {
  CaptchaVerifyContext,
  CompanyLookupContext,
  CompanyLookupCountry,
  DeliveredContext,
  FormsListFilterContext,
  FormsRuntimeConfig,
  ModuleOptions,
  PublicModuleOptions,
  SubmittedContext,
} from './types'

export type * from './types'

/** Built-in company register drivers: name -> file (relative to this one) and export. */
const BUILTIN_COMPANY_DRIVERS: Record<string, { path: string, exportName: string }> = {
  apicvr: { path: './runtime/server/utils/company/apicvr', exportName: 'apicvrDriver' },
  brreg: { path: './runtime/server/utils/company/brreg', exportName: 'brregDriver' },
}

declare module '@nuxt/schema' {
  interface NuxtConfig {
    forms?: ModuleOptions
  }

  interface RuntimeConfig {
    forms: FormsRuntimeConfig
  }

  interface PublicRuntimeConfig {
    forms: PublicModuleOptions
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /**
     * A valid submission was received (and stored, unless the form has `storage: 'none'`). Deliver it
     * here (webhooks, CRM, ...); set `ctx.delivered = true` once done. Throwing marks delivery failed.
     */
    'forms:submitted': (ctx: SubmittedContext) => void | Promise<void>
    /**
     * A captcha token must be verified. Set `ctx.valid` to decide; when left `undefined` the provider's
     * siteverify endpoint is called with the configured secret key. Lets hosts and tests replace the network call.
     */
    'forms:captcha:verify': (ctx: CaptchaVerifyContext) => void | Promise<void>
    /**
     * A company register lookup runs (`ctx.query.country` says which register). Set `ctx.results` to answer it yourself
     * (a host's own register, tests); `await ctx.driver()` gives the configured driver's answer to enrich. Left
     * `undefined` the driver answers.
     */
    'forms:company:lookup': (ctx: CompanyLookupContext) => void | Promise<void>
    /**
     * Narrow the staff lists of forms: push conditions on `schema.forms` to `ctx.where`. Mirror here any policy a host
     * adds on `forms:manage`, since lists check without a record and so run no record policy.
     */
    'forms:list:filter': (ctx: FormsListFilterContext) => void | Promise<void>
    /** Delivery of a submission finished (successfully or not). */
    'forms:delivered': (ctx: DeliveredContext) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/forms'

export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'forms' },
  defaults: {
    settings: { pages: {}, rateLimit: 10, rateLimitWindowSeconds: 600 },
    seed: { enabled: false, forms: [] },
  },
  moduleDependencies: nuxt => ({
    ...serverModuleDependencies(nuxt, { '@nuxthub/core': { version: '>=0.10', defaults: { kv: true, blob: true } } }),
    '@frigear-nu/module-kit': { version: '>=0.0.1' },
    '@frigear-nu/auth': { version: '>=0.0.1' },
    ...serverModuleDependencies(nuxt, { '@frigear-nu/mcp': { version: '>=0.0.1' } }),
    '@frigear-nu/users': { version: '>=0.0.1' },
    '@frigear-nu/notify': { version: '>=0.0.1' },
    '@frigear-nu/ui': { version: '>=0.0.1' },
    '@frigear-nu/menu': { version: '>=0.0.1', optional: true },
    // The admin pages only exist with the admin shell; its page components come from `@frigear-nu/ui`.
    '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
  }),
  setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    // Permissions and the `forms` scope (`runtime/access.ts`).
    registerAccess(nuxt, formsAccess)
    const resolver = createResolver(import.meta.url)
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))

    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    const settings = options.settings ?? {}

    const formPath = resolvePagePath(settings.pages?.form, '/forms/:slug')
    // The admin pages are built from the components of `@frigear-nu/admin`, so they only exist with it.
    const withAdmin = hasNuxtModule('@frigear-nu/admin')
    const adminPage = (setting: string | boolean | undefined, ...segments: string[]) =>
      withAdmin ? resolvePagePath(setting, adminRoute(nuxt, 'forms', ...segments)) : undefined
    const adminPath = adminPage(settings.pages?.admin)
    const adminFormPath = adminPage(settings.pages?.adminForm, ':id')
    const adminSubmissionsPath = adminPage(settings.pages?.adminSubmissions, ':id', 'submissions')
    const adminSubmissionPath = adminPage(settings.pages?.adminSubmission, ':id', 'submissions', ':submissionId')

    // Forms managed in nuxt.config: a duplicate slug or an invalid definition fails the build, not the first request.
    const managed = (options.managed ?? []).map(form => ({
      ...form,
      type: form.type ?? 'form' as const,
      status: form.status ?? (form.type === 'template' ? 'draft' as const : 'published' as const),
    }))
    const managedSlugs = new Set<string>()
    for (const form of managed) {
      if (managedSlugs.has(form.slug)) throw new Error(`[forms] forms.managed: the slug "${form.slug}" is used twice.`)
      managedSlugs.add(form.slug)
      try {
        form.definition = parseFormDefinition(form.definition)
      }
      catch (error) {
        throw new Error(`[forms] forms.managed: the definition of "${form.slug}" is invalid: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
      }
    }

    // Only countries with a driver; `false` or a missing entry leaves the country without lookups.
    const companyLookupDrivers = Object.fromEntries(Object.entries(options.companyLookup?.drivers ?? {})
      .filter(([, driver]) => !!driver)) as Partial<Record<CompanyLookupCountry, string>>

    nuxt.options.runtimeConfig.forms = {
      rateLimit: settings.rateLimit ?? 10,
      rateLimitWindowSeconds: settings.rateLimitWindowSeconds ?? 600,
      seed: { enabled: options.seed?.enabled ?? false, forms: options.seed?.forms ?? [] },
      managed,
      captcha: {
        turnstile: { secretKey: options.captcha?.turnstile?.secretKey ?? '' },
        recaptcha: { secretKey: options.captcha?.recaptcha?.secretKey ?? '' },
        hcaptcha: { secretKey: options.captcha?.hcaptcha?.secretKey ?? '' },
      },
      encryptionKey: options.encryptionKey ?? '',
      companyLookup: { drivers: companyLookupDrivers, rateLimit: options.companyLookup?.rateLimit ?? 30 },
    }
    // A deprecated fallback encryption key, kept so secrets encrypted with it stay readable (new apps rely on the key
    // derived from NUXT_APP_SECRET). nuxt-auth-utils 0.6 no longer declares `session.password`, and Nuxt only lets
    // `NUXT_SESSION_PASSWORD` override a key declared at build time.
    const withSession = nuxt.options.runtimeConfig as { session?: { password?: string } }
    withSession.session ??= {}
    withSession.session.password ??= ''
    nuxt.options.runtimeConfig.public.forms = {
      pages: {
        form: formPath,
        admin: adminPath,
        adminForm: adminFormPath,
        adminSubmissions: adminSubmissionsPath,
        adminSubmission: adminSubmissionPath,
      },
      captcha: {
        turnstile: { siteKey: options.captcha?.turnstile?.siteKey ?? '' },
        recaptcha: { siteKey: options.captcha?.recaptcha?.siteKey ?? '' },
        hcaptcha: { siteKey: options.captcha?.hcaptcha?.siteKey ?? '' },
        defaultProvider: options.captcha?.defaultProvider ?? 'turnstile',
      },
      companyLookup: { countries: Object.keys(companyLookupDrivers) as CompanyLookupCountry[] },
    }

    // --- Database -------------------------------------------------------------------------
    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/server/db/schema.${dialect}`,
    })

    // --- Admin dashboard ------------------------------------------------------------------
    // New submissions of the last 7 days as a stat, and failed deliveries on the "Needs attention" card, for staff with
    // `forms:manage` (the routes check it too).
    if (adminPath && !isClientOnlyApp(nuxt)) {
      if (hasNuxtModule('@frigear-nu/widget')) {
        extendAdminDashboard(nuxt, {
          id: 'forms-submissions-stat',
          component: resolver.resolve('./runtime/app/widgets/NewSubmissionsStat.vue'),
          title: 'Submissions, 7 days',
          titleKey: 'forms.admin.dashboard.submissionsStat',
          order: 13,
          size: { cols: 1, maxCols: 2 },
          permission: formsAccess.permissions.manage,
        }, 'top')
      }
      extendAdminAttention(nuxt, {
        id: 'forms.failed',
        label: 'Form submissions that failed delivery',
        labelKey: 'forms.admin.attention.failed',
        icon: 'i-lucide-send-horizontal',
        severity: 'error',
        permission: formsAccess.permissions.manage,
        handler: resolver.resolve('./runtime/server/attention/failed'),
        order: 40,
      })
    }

    // --- API routes -----------------------------------------------------------------------
    // Staff routes. The static `import`, `summary` and `submissions` segments win over `:id` in h3's radix router, so
    // `/api/admin/forms/import` and `/api/admin/forms/submissions/:id` never reach the `:id` handlers.
    addModuleRoutes(resolver, [
      { method: 'get', path: '', file: 'admin/forms.get' },
      { method: 'post', path: '', file: 'admin/forms.post' },
      { method: 'post', path: 'import', file: 'admin/import.post' },
      { method: 'get', path: 'summary', file: 'admin/summary.get' },
      { method: 'get', path: 'submissions/:id', file: 'admin/submission.get' },
      { method: 'get', path: 'submissions/:id/export.csv', file: 'admin/submission-export.get' },
      { method: 'get', path: 'submissions/:id/files/:fileId', file: 'admin/submission-file.get' },
      { method: 'post', path: 'submissions/:id/redeliver', file: 'admin/submission-redeliver.post' },
      { method: 'get', path: ':id', file: 'admin/form.get' },
      { method: 'patch', path: ':id', file: 'admin/form.patch' },
      { method: 'delete', path: ':id', file: 'admin/form.delete' },
      { method: 'post', path: ':id/clone', file: 'admin/form-clone.post' },
      { method: 'get', path: ':id/submissions', file: 'admin/submissions.get' },
      { method: 'get', path: ':id/tokens', file: 'admin/form-tokens.get' },
      { method: 'post', path: ':id/tokens', file: 'admin/form-tokens.post' },
      { method: 'delete', path: ':id/tokens/:tokenId', file: 'admin/form-token.delete' },
      { method: 'get', path: ':id/password', file: 'admin/form-password.get' },
      { method: 'put', path: ':id/password', file: 'admin/form-password.put' },
      { method: 'delete', path: ':id/password', file: 'admin/form-password.delete' },
      { method: 'get', path: ':id/secrets', file: 'admin/form-secrets.get' },
      { method: 'put', path: ':id/secrets/:key', file: 'admin/form-secret.put' },
      { method: 'delete', path: ':id/secrets/:key', file: 'admin/form-secret.delete' },
    ], { base: '/api/admin/forms' })
    // Public routes. The static `lookup` segment wins over `:slug` in h3's radix router.
    addModuleRoutes(resolver, [
      { method: 'get', path: 'lookup/company', file: 'public/lookup-company.get' },
      { method: 'get', path: ':slug', file: 'public/form.get' },
      { method: 'get', path: ':slug/access', file: 'public/access.get' },
      { method: 'post', path: ':slug/submit', file: 'public/submit.post' },
    ], { base: '/api/forms' })

    // The company register driver of each country, one virtual module importing only the configured ones. A name
    // that is not built in is a path (from the app's root) to a module whose default export is the driver; `custom`
    // has no driver, only the `forms:company:lookup` hook answers.
    addServerTemplate({
      filename: '#forms/company-lookup-drivers',
      getContents: async () => {
        const entries = Object.entries(companyLookupDrivers).filter(([, driver]) => driver !== 'custom')
        const imports = await Promise.all(entries.map(async ([, driver], index) => {
          const builtin = BUILTIN_COMPANY_DRIVERS[driver]
          return builtin
            ? `import { ${builtin.exportName} as driver${index} } from ${JSON.stringify(await resolver.resolvePath(builtin.path))}`
            : `import driver${index} from ${JSON.stringify(await resolver.resolvePath(driver, { cwd: nuxt.options.rootDir }))}`
        }))
        return [...imports, `export default { ${entries.map(([country], index) => `${country}: driver${index}`).join(', ')} }`].join('\n')
      },
    })
    addTypeTemplate({
      filename: 'types/forms-company-lookup-drivers.d.ts',
      getContents: () => `declare module '#forms/company-lookup-drivers' {
  import type { CompanyLookupCountry, CompanyLookupDriver } from ${JSON.stringify(resolver.resolve('./types'))}
  const drivers: Partial<Record<CompanyLookupCountry, CompanyLookupDriver>>
  export default drivers
}
`,
    }, { nitro: true, nuxt: true })

    inlineModuleRuntime(nuxt, resolver)
    // Publishing and file downloads, recorded with `recordAction` for the audit log; a form going live or offline is in
    // the staff's activity feed too (no scopes: forms belong to no operation or team).
    registerActions(nuxt, {
      module: 'forms',
      actions: {
        'forms.form.published': { kind: 'change', feed: true, icon: 'i-lucide-globe' },
        'forms.form.unpublished': { kind: 'change', feed: true, icon: 'i-lucide-globe-lock' },
        'forms.submissionFile.downloaded': { kind: 'download' },
      },
    })
    // A client-only app (`isClientOnlyApp`, e.g. a mobile app) calls a remote API: no server utils, MCP or plugins.
    if (!isClientOnlyApp(nuxt)) {
      addServerImportsDir(resolver.resolve('./runtime/server/utils'))
      if (settings.mcp === true) addMcpDefinitions(nuxt, resolver.resolve('./runtime/server/mcp'))
      addNitroPlugin(resolver.resolve('./runtime/server/plugins/encryption'))
      addNitroPlugin(resolver.resolve('./runtime/server/plugins/email-delivery'))
      addNitroPlugin(resolver.resolve('./runtime/server/plugins/seed'))
    }

    // --- App runtime ----------------------------------------------------------------------
    addImports([
      { name: 'useForm', from: resolver.resolve('./runtime/app/composables/useForms') },
      { name: 'useFormAccess', from: resolver.resolve('./runtime/app/composables/useForms') },
      { name: 'FORM_PASSWORD_HEADER', from: resolver.resolve('./runtime/app/composables/useForms') },
      { name: 'useFormsLocale', from: resolver.resolve('./runtime/app/composables/useForms') },
      { name: 'useFormsLocales', from: resolver.resolve('./runtime/app/composables/useForms') },
      { name: 'useFormsPaths', from: resolver.resolve('./runtime/app/composables/useForms') },
      { name: 'useFormLink', from: resolver.resolve('./runtime/app/composables/useForms') },
      { name: 'useFormStepper', from: resolver.resolve('./runtime/app/composables/useFormStepper') },
      { name: 'useFormActions', from: resolver.resolve('./runtime/app/composables/useFormActions') },
      { name: 'FORMS_LIST_KEY', from: resolver.resolve('./runtime/app/composables/useFormActions') },
    ])
    addComponentsDir({ path: resolver.resolve('./runtime/app/components') })
    // Global so MDC (Nuxt Content) resolves `::form-embed{slug="..."}` in any collection without a local wrapper.
    addComponent({ name: 'FormEmbed', filePath: resolver.resolve('./runtime/app/components/FormEmbed.vue'), global: true })

    // Pages are opt-in (they require `@nuxt/ui` in the consuming app).
    addModulePages(MODULE_NAME, resolver, [
      { name: 'forms-form', path: formPath, file: './runtime/app/pages/form.vue' },
      { name: 'forms-admin', path: adminPath, file: './runtime/app/pages/admin.vue' },
      { name: 'forms-admin-form', path: adminFormPath, file: './runtime/app/pages/admin-form.vue' },
      { name: 'forms-admin-submissions', path: adminSubmissionsPath, file: './runtime/app/pages/admin-submissions.vue' },
      { name: 'forms-admin-submission', path: adminSubmissionPath, file: './runtime/app/pages/admin-submission.vue' },
    ])

    addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus'), menu: 'admin.nav' })
  },
})
