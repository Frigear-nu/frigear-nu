import type { Nuxt } from '@nuxt/schema'

// Build-time registration for other modules' `setup()`, collected by `@frigear-nu/oauth-server` at `modules:done` (so the
// order in which modules are installed does not matter).

declare module '@nuxt/schema' {
  interface NuxtHooks {
    /** The RFC 8707 resources tokens may be issued for (`addOAuthResource`), next to `oauthServer.resources`. */
    'oauth-server:resources': (resources: string[]) => void | Promise<void>
  }
}

/**
 * Registers RFC 8707 resources tokens may be issued for: a path of this site (`/mcp`, resolved against the issuer) or an
 * absolute URL. A token for a resource carries it as `aud` and is only accepted on requests under its path; dynamic
 * clients (CIMD, DCR) get the first registered resource when they name none. `@frigear-nu/mcp` registers its route.
 */
export function addOAuthResource(nuxt: Nuxt, ...resources: string[]) {
  nuxt.hook('oauth-server:resources', (list) => {
    list.push(...resources)
  })
}
