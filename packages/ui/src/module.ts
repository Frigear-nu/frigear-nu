import { defu } from 'defu'
import { defineNuxtModule, createResolver, addComponentsDir, addImportsDir, addPlugin, hasNuxtModule } from '@nuxt/kit'
import { addOptionalImports, inlineModuleRuntime, registerTailwindSource } from '@frigear-nu/module-kit/utils'
import { defaultI18nConfig } from './internal/utils'

const resolver = createResolver(import.meta.url)

export interface ModuleOptions {
  /** Keyboard shortcuts on buttons (`TooltipButton :kbds`, `useShortcut`), such as ⌘↵ to submit a form. */
  shortcuts?: {
    /** `false` turns every shortcut off: no keys bind and no hints show. Default `true`. */
    enabled?: boolean
    /** `false` hides the key hints on buttons and in tooltips; the keys still work. Default `true`. */
    hints?: boolean
  }
}

declare module 'nuxt/schema' {
  interface NuxtConfig {
    frigearUi?: ModuleOptions
  }

  interface PublicRuntimeConfig {
    frigearUi?: { shortcuts?: { enabled?: boolean, hints?: boolean } }
  }
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: '@frigear-nu/ui',
    configKey: 'frigearUi',
    version: '0.0.1',
    compatibility: {
      nuxt: '>=4.0.0',
    },
  },
  defaults: {
    shortcuts: { enabled: true, hints: true },
  },
  moduleDependencies: {
    '@nuxt/ui': {},
    '@frigear-nu/module-kit': {},
    // Only needed for `MonacoCodeEditor`, which is registered when the host installs `nuxt-monaco-editor` itself.
    'nuxt-monaco-editor': {
      optional: true,
    },
    '@nuxtjs/i18n': {
      optional: true,
    },
  },
  setup(options, nuxt) {
    inlineModuleRuntime(nuxt, resolver)

    // Public, so the runtime reads it and `NUXT_PUBLIC_FRIGEAR_UI_SHORTCUTS_HINTS=false` can override it per deploy.
    nuxt.options.runtimeConfig.public.frigearUi = defu(nuxt.options.runtimeConfig.public.frigearUi as object | undefined, {
      shortcuts: { enabled: options.shortcuts?.enabled !== false, hints: options.shortcuts?.hints !== false },
    })

    // Tailwind must see the classes of these components, wherever the package is installed.
    registerTailwindSource(nuxt, resolver.resolve('./runtime'))

    // Every component is a lazy auto-import, resolved by name where it is used. None is registered with
    // `global: true`: a global component is bundled into the app entry and transformed before the first
    // render of every page, and none of these is referenced dynamically (Nuxt Content, `resolveComponent`).
    addComponentsDir({
      path: resolver.resolve('./runtime/components'),
      prefix: '',
      pathPrefix: false,
      ignore: hasNuxtModule('nuxt-monaco-editor', nuxt) ? [] : ['**/MonacoCodeEditor.vue'],
    })

    // Auto-import composables and the pure helpers (`errorMessage`, `formatDate`, `statusColor`, …)
    addImportsDir(resolver.resolve('./runtime/composables'))
    addImportsDir(resolver.resolve('./runtime/utils'))

    // `useCachedFetch`'s responses belong to the signed-in user: forgotten when they sign out or another user signs in.
    // Who is signed in comes from `@frigear-nu/auth` (either mode), checked once every module is installed.
    addOptionalImports(nuxt, '#ui/optional', [
      {
        name: 'useUserSession',
        available: () => hasNuxtModule('@frigear-nu/auth', nuxt) || hasNuxtModule('nuxt-auth-utils', nuxt),
        fallback: 'undefined',
        fallbackType: `undefined | (() => { user: import('vue').Ref<unknown> })`,
      },
    ])
    addPlugin({ src: resolver.resolve('./runtime/plugins/cached-fetch-owner.client'), mode: 'client' })
  },
  hooks: {
    'i18n:registerModule': (register) => {
      register(defaultI18nConfig(resolver))
    },
  },
})

declare module '@nuxt/schema' {
  interface AppConfigInput {
    frigearUi?: {
      /** The app's IANA time zone for `useFormat()`, e.g. `Europe/Copenhagen`. */
      timeZone?: string
      /** The country preselected in `PhoneInput` (ISO 3166-1 alpha-2). */
      phoneCountry?: string
      /** The MDC components `ContentEditor` offers, keyed by their Markdown name (`perk-list`); `false` removes one. */
      contentComponents?: import('./runtime/content/registry').ContentComponentRegistry
    }
  }
}
