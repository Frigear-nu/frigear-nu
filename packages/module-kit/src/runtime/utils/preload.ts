import { isAbsolute, resolve } from 'node:path'
import { addServerHandler, addTemplate, addTypeTemplate, createResolver } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { isClientOnlyApp } from './client-only'
import { defineVirtualRegistry } from './registry'

/**
 * A module's piece of an area's preload: data a page of the area reads on its first render, loaded together with every
 * other module's piece in one request (`GET /api/<area>/preload`) instead of one request per module.
 */
export interface PreloadProvider {
  /** The area the data is shown in, e.g. `account`. Its owner serves the route (`servePreloadArea`). */
  area: string
  /**
   * The response key, and the `useCachedFetch` key the module's own composable reads the same data with: the preload
   * primes that cache entry, so the composable renders it without a request of its own.
   */
  key: string
  /**
   * Server file whose default export is `(event: H3Event) => Promise<data>`, absolute (`resolver.resolve(...)`) or
   * relative to the app's `rootDir`. It returns exactly what the module's own endpoint for `key` returns.
   */
  handler: string
}

/** An area that serves its preload, registered through `servePreloadArea`. */
export interface PreloadArea {
  area: string
  /** The URL of the area's preload route. */
  route: string
}

declare module '@nuxt/schema' {
  interface NuxtOptions {
    /** Preload providers registered through `registerPreloadProvider`, in registration order. */
    _preloadProviders?: PreloadProvider[]
    /** Areas that serve a preload route (`servePreloadArea`). */
    _preloadAreas?: PreloadArea[]
  }
}

const NAME = /^[\w.:-]+$/
const AREA = /^[a-z][\w-]*$/

/** The default URL of an area's preload route. */
export const preloadRoute = (area: string) => `/api/${area}/preload`

/**
 * Add a piece of data to an area's preload, so the area loads it together with every other module's in one request.
 * Call it from your module's `setup()`:
 *
 * ```ts
 * registerPreloadProvider(nuxt, {
 *   area: 'account',
 *   key: 'events:tickets:mine', // the key `useMyTickets()` passes to `useCachedFetch`
 *   handler: resolver.resolve('./runtime/server/preload/my-tickets'),
 * })
 * ```
 *
 * The route does not authenticate: the handler checks what it needs, as your own route does
 * (`authorize(event, 'tickets:read')`), or nothing for data every visitor may see. A handler that throws is left out
 * of the response and the composable fetches the data from your endpoint instead.
 */
export function registerPreloadProvider(nuxt: Nuxt, provider: PreloadProvider): void {
  for (const field of ['area', 'key'] as const) {
    if (!NAME.test(provider[field] ?? '')) {
      throw new Error(`[@frigear-nu/module-kit] registerPreloadProvider: invalid ${field} ${JSON.stringify(provider[field])} (letters, digits, \`_ . : -\`).`)
    }
  }
  if (!provider.handler) throw new Error(`[@frigear-nu/module-kit] registerPreloadProvider: "${provider.key}" has no handler.`)

  const providers = nuxt.options._preloadProviders ||= []
  if (providers.some(entry => entry.area === provider.area && entry.key === provider.key)) {
    throw new Error(`[@frigear-nu/module-kit] registerPreloadProvider: "${provider.key}" is already registered for the "${provider.area}" area.`)
  }
  const handler = isAbsolute(provider.handler) ? provider.handler : resolve(nuxt.options.rootDir, provider.handler)
  providers.push({ area: provider.area, key: provider.key, handler })
}

/** The registered preload providers, optionally of one area. */
export function getPreloadProviders(nuxt: Nuxt, area?: string): PreloadProvider[] {
  const providers = nuxt.options._preloadProviders ?? []
  return area === undefined ? [...providers] : providers.filter(provider => provider.area === area)
}

/** The areas that serve a preload route. */
export function getPreloadAreas(nuxt: Nuxt): PreloadArea[] {
  return [...nuxt.options._preloadAreas ?? []]
}

/** Source of `#preload/providers`: `providers[area]` is the list of `{ key, handler }` of that area. */
export function preloadProvidersTemplate(providers: PreloadProvider[]): string {
  const areas = new Map<string, string[]>()
  providers.forEach((provider, index) => {
    const entries = areas.get(provider.area) ?? []
    entries.push(`{ key: ${JSON.stringify(provider.key)}, handler: provider${index} }`)
    areas.set(provider.area, entries)
  })
  return [
    ...providers.map((provider, index) => `import provider${index} from ${JSON.stringify(provider.handler)}`),
    `export const providers = {${[...areas].map(([area, entries]) => `\n  ${JSON.stringify(area)}: [${entries.join(', ')}],`).join('')}\n}`,
    '',
  ].join('\n')
}

/** Source of an area's route handler: the shared handler, bound to the area's providers. */
export function preloadHandlerTemplate(area: string, runtime: string): string {
  return [
    `import { createPreloadHandler } from ${JSON.stringify(runtime)}`,
    `import { providers } from '#preload/providers'`,
    `export default createPreloadHandler(${JSON.stringify(area)}, providers[${JSON.stringify(area)}] ?? [])`,
    '',
  ].join('\n')
}

function definePreloadRegistry(nuxt: Nuxt): void {
  defineVirtualRegistry(nuxt, {
    filename: '#preload/providers',
    target: 'server',
    collect: () => getPreloadProviders(nuxt),
    contents: preloadProvidersTemplate,
  })

  addTypeTemplate({
    filename: 'types/preload-providers.d.ts',
    getContents: () => `declare module '#preload/providers' {
  export const providers: Record<string, Array<{ key: string, handler: (event: import('h3').H3Event) => unknown }>>
}
export {}
`,
  }, { nitro: true, nuxt: true })
}

/**
 * Serve an area's preload: mounts `GET /api/<area>/preload` (or `route`), which runs every provider registered for
 * the area and returns `{ [key]: data }`. Called by the module that owns the area (Account serves `account`), which
 * also loads it with `loadPreload(area)` from a route middleware of the area's pages. Calling it again for the same
 * area and route does nothing.
 *
 * ```ts
 * servePreloadArea(nuxt, { area: 'account' }) // GET /api/account/preload
 * ```
 */
export function servePreloadArea(nuxt: Nuxt, options: { area: string, route?: string }): PreloadArea {
  if (!AREA.test(options.area ?? '')) {
    throw new Error(`[@frigear-nu/module-kit] servePreloadArea: invalid area ${JSON.stringify(options.area)} (lowercase letters, digits, \`_ -\`).`)
  }
  const route = options.route ?? preloadRoute(options.area)
  const areas = nuxt.options._preloadAreas ||= []
  const existing = areas.find(entry => entry.area === options.area)
  if (existing) {
    if (existing.route === route) return existing
    throw new Error(`[@frigear-nu/module-kit] servePreloadArea: the "${options.area}" area is already served at ${existing.route}.`)
  }
  const entry = { area: options.area, route }
  areas.push(entry)
  // A client-only app has no server to mount it on (see `isClientOnlyApp`): it calls the route of the website it talks to.
  if (isClientOnlyApp(nuxt)) return entry
  if (areas.length === 1) definePreloadRegistry(nuxt)

  const runtime = createResolver(import.meta.url).resolve('../server/preload')
  const template = addTemplate({
    filename: `preload/${options.area}.get.mjs`,
    write: true,
    getContents: () => preloadHandlerTemplate(options.area, runtime),
  })
  addServerHandler({ route, method: 'get', handler: template.dst })
  return entry
}
