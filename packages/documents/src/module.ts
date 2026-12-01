import { addImports, addComponentsDir, addServerImportsDir, createResolver, defineNuxtModule, hasNuxtModule } from '@nuxt/kit'
import {
  addModulePages,
  addModuleRoutes,
  addOptionalMenuSource,
  inlineModuleRuntime,
  isClientOnlyApp,
  joinPagePath,
  registerDatabaseTable,
  registerLocales,
  registerModule,
  registerTailwindSource,
  resolveDashboardHubPath,
  resolvePagePath,
  serverModuleDependencies,
} from '@frigear-nu/module-kit/utils'
import { addPolicies, guardPages, registerAccess } from '@frigear-nu/auth/utils'
import { documentsAccess } from './runtime/access'
import { DOCUMENTS_MAX_FILE_BYTES } from './runtime/utils/file'
import type { ModuleOptions, PublicModuleOptions } from './types'

export type * from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    documents?: ModuleOptions
  }

  interface PublicRuntimeConfig {
    documents: PublicModuleOptions
  }
}

const MODULE_NAME = '@frigear-nu/documents'

// No existing package owns stored files people browse by folder (help-center owns articles, forms owns submissions),
// so documents are a module of their own. Access is auth's grant lists only: a document's list, or its folder's when it
// has none (`grants: null`), and every folder above it must admit the reader.
export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'documents' },
  defaults: {
    settings: { pages: {} },
  },
  moduleDependencies: nuxt => ({
    // Files are stored in NuxtHub Blob (R2 on Cloudflare), the rows in its database.
    ...serverModuleDependencies(nuxt, { '@nuxthub/core': { version: '>=0.10', defaults: { blob: true } } }),
    '@frigear-nu/module-kit': { version: '>=0.0.1' },
    '@frigear-nu/auth': { version: '>=0.0.1' },
    '@frigear-nu/ui': { version: '>=0.0.1' },
    '@frigear-nu/menu': { version: '>=0.0.1', optional: true },
    // Provides the admin route and shell the staff page lives in.
    '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
    // The browse page is an area of its signed-in hub (`/dashboard/documents`).
    '@frigear-nu/dashboard': { version: '>=0.0.0', optional: true },
  }),
  async setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    const resolver = createResolver(import.meta.url)
    // `documents:manage`, `documents:read` and the `documents` scope (`runtime/access.ts`).
    registerAccess(nuxt, documentsAccess, { from: MODULE_NAME })
    // The record rule of `documents:read`: the list that applies to the document admits the user.
    addPolicies(nuxt, { path: resolver.resolve('./runtime/server/policies') })
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))
    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    const settings = options.settings ?? {}

    // --- Where things live -------------------------------------------------------------------
    // Browsing is an area of the signed-in hub of `@frigear-nu/dashboard` (`/dashboard/documents`, in the hub's layout,
    // guard and `dashboard` menu). Without the hub only a path of its own makes a page.
    const hub = resolveDashboardHubPath(nuxt)
    const browseSetting = settings.pages?.browse ?? true
    const browsePath = typeof browseSetting === 'string'
      ? browseSetting
      : browseSetting && hub ? joinPagePath(hub, 'documents') : undefined
    let adminPath: string | undefined
    if (hasNuxtModule('@frigear-nu/admin')) {
      const { adminRoute } = await import('@frigear-nu/admin/utils')
      adminPath = resolvePagePath(settings.pages?.admin ?? true, adminRoute(nuxt, 'documents'))
    }

    const publicConfig: PublicModuleOptions = {
      pages: { browse: browsePath, admin: adminPath },
      maxFileBytes: settings.maxFileBytes ?? DOCUMENTS_MAX_FILE_BYTES,
    }
    nuxt.options.runtimeConfig.public.documents = publicConfig

    // --- Database -------------------------------------------------------------------------
    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/server/db/schema.${dialect}`,
    })

    // --- API routes -----------------------------------------------------------------------
    addModuleRoutes(resolver, [
      { method: 'get', path: '', file: 'browse.get' },
      { method: 'get', path: ':id/download', file: 'download.get' },
    ], { base: '/api/documents' })

    addModuleRoutes(resolver, [
      { method: 'get', path: '', file: 'admin/documents.get' },
      { method: 'post', path: 'folders', file: 'admin/folders.post' },
      { method: 'post', path: 'files', file: 'admin/files.post' },
      { method: 'patch', path: ':id', file: 'admin/document.patch' },
      { method: 'delete', path: ':id', file: 'admin/document.delete' },
      { method: 'put', path: ':id/file', file: 'admin/document-file.put' },
    ], { base: '/api/admin/documents' })

    // A client-only app (`isClientOnlyApp`, e.g. a mobile app) calls a remote API: no server utils.
    if (!isClientOnlyApp(nuxt)) addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    inlineModuleRuntime(nuxt, resolver)

    // --- App runtime ----------------------------------------------------------------------
    addImports([
      { name: 'useDocumentActions', from: resolver.resolve('./runtime/app/composables/useDocumentActions') },
      { name: 'useDocumentsTranslate', from: resolver.resolve('./runtime/app/composables/useDocumentsTranslate') },
    ])
    addComponentsDir({ path: resolver.resolve('./runtime/app/components') })

    addModulePages(MODULE_NAME, resolver, [
      { name: 'documents-browse', path: browsePath, file: './runtime/app/pages/browse.vue' },
      { name: 'documents-admin', path: adminPath, file: './runtime/app/pages/admin.vue' },
    ])
    // Under the hub, the hub guards the page; a path of its own is guarded here (signed-in people only).
    if (browsePath && !(hub && browsePath.startsWith(`${hub}/`)) && hasNuxtModule('@frigear-nu/authorization')) {
      guardPages(nuxt, [browsePath])
    }

    // The browse page in the hub's `dashboard` menu, the staff page in `admin.nav` (Manage).
    if (browsePath) addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus/dashboard'), menu: 'dashboard' })
    if (adminPath) addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus/admin'), menu: 'admin.nav' })
  },
})
