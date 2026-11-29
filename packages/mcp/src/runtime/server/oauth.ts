import type { H3Event } from 'h3'
import { getRequestURL } from 'h3'
import { useRuntimeConfig } from 'nitropack/runtime'
import { registry } from '#auth/permissions'
import type { McpOAuthRuntimeConfig } from '../../types'

export const PROTECTED_RESOURCE_PATH = '/.well-known/oauth-protected-resource'

export function useMcpOAuthConfig(event?: H3Event): McpOAuthRuntimeConfig {
  const config = (useRuntimeConfig(event) as { mcpModules?: { oauth?: Partial<McpOAuthRuntimeConfig> } }).mcpModules?.oauth
  return {
    enabled: config?.enabled === true,
    route: config?.route || '/mcp',
    requireAuth: config?.requireAuth !== false,
    authorizationServer: config?.authorizationServer || '',
    scopes: Array.isArray(config?.scopes) ? config.scopes : [],
    handlers: config?.handlers === true,
    name: config?.name || '',
  }
}

const trimSlashes = (value: string) => value.replace(/\/+$/, '')

/**
 * The authorization server's issuer: the external one, else `@frigear-nu/oauth-server`'s (`oauthServer.issuer`, else the
 * request origin, as `getOAuthIssuer` decides it).
 */
export function getMcpOAuthIssuer(event: H3Event, config = useMcpOAuthConfig(event)): string {
  if (config.authorizationServer) return trimSlashes(config.authorizationServer)
  const issuer = (useRuntimeConfig(event) as { oauthServer?: { issuer?: string } }).oauthServer?.issuer
  return trimSlashes(issuer || getRequestURL(event).origin)
}

/**
 * The MCP endpoint as an RFC 8707 resource: exactly what `@frigear-nu/oauth-server` registered for the route (the
 * route resolved against its issuer, without a trailing `/`), so the tokens' `aud` and the metadata's `resource` match.
 * With an external authorization server, the route on this site's origin.
 */
export function getMcpOAuthResource(event: H3Event, config = useMcpOAuthConfig(event)): string {
  const base = config.authorizationServer ? getRequestURL(event).origin : getMcpOAuthIssuer(event, config)
  const url = new URL(`${trimSlashes(base)}${config.route}`)
  return `${url.origin}${trimSlashes(url.pathname)}`
}

/** Where the resource's metadata lives (RFC 9728 §3.1): the well-known path inserted before the resource's path. */
export function getMcpProtectedResourceMetadataUrl(event: H3Event, config = useMcpOAuthConfig(event)): string {
  const resource = new URL(getMcpOAuthResource(event, config))
  return `${resource.origin}${PROTECTED_RESOURCE_PATH}${trimSlashes(resource.pathname)}`
}

let derivedScopes: string[] | undefined

/**
 * The scopes clients should ask for: `oauth.scopes`, else the permissions of the MCP definitions a token may carry
 * (registered, not `sessionOnly`), so a client signs in for what the tools need and the consent screen lists it. The
 * definitions are imported on first use, so the middleware does not load every tool on each cold start.
 */
export async function getMcpOAuthScopes(config: McpOAuthRuntimeConfig): Promise<string[]> {
  if (config.scopes.length) return config.scopes
  if (!derivedScopes) {
    const [{ tools }, { resources }, { prompts }] = await Promise.all([
      import('#nuxt-mcp-toolkit/tools.mjs'),
      import('#nuxt-mcp-toolkit/resources.mjs'),
      import('#nuxt-mcp-toolkit/prompts.mjs'),
    ])
    const definitions = [...tools, ...resources, ...prompts] as Array<{ _meta?: Record<string, unknown> }>
    const names = definitions.map(definition => definition._meta?.['frigear-nu/permission']).filter((name): name is string => typeof name === 'string')
    derivedScopes = [...new Set(names)].filter((name) => {
      const permission = Object.hasOwn(registry.permissions, name) ? registry.permissions[name] : undefined
      return !!permission && !permission.sessionOnly
    }).sort()
  }
  return derivedScopes
}

/** Whether a request path is the MCP route, or one of the toolkit's custom handlers under it (`/mcp/:handler`). */
export function isMcpEndpointPath(path: string, config: McpOAuthRuntimeConfig): boolean {
  const pathname = trimSlashes(path.split('?', 1)[0] ?? '') || '/'
  if (pathname === trimSlashes(config.route)) return true
  if (!config.handlers) return false
  // The toolkit mounts custom handlers at `/mcp/:handler`, whatever the route. Its badge and deeplink stay public.
  const match = /^\/mcp\/([^/]+)$/.exec(pathname)
  return !!match && !['badge.svg', 'deeplink'].includes(match[1]!)
}
