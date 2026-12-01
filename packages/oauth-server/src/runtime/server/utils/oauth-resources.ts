import type { H3Event } from 'h3'
import type { OAuthApplication, OAuthApplicationSource, OAuthDynamicSource } from '../../../types'
import { normalizeResource, parseList } from '../../utils'

/** Whether an application registered itself (CIMD, DCR): public, unlisted, read-only, tokens only for a resource. */
export function isOAuthDynamicSource(source: OAuthApplicationSource | string | null | undefined): source is OAuthDynamicSource {
  return source === 'dcr' || source === 'cimd'
}

/** `dynamicClients` with `allowedHosts` as a list (env gives a comma separated string). */
export function getOAuthDynamicClientsConfig() {
  const config = useOAuthConfig().dynamicClients
  return { ...config, allowedHosts: parseList(config.allowedHosts) }
}

/** Whether new sign-ins and token requests of this kind of dynamic client are on (`dynamicClients.cimd` / `.dcr`). */
export function isOAuthDynamicSourceEnabled(source: OAuthDynamicSource): boolean {
  const config = useOAuthConfig().dynamicClients
  return source === 'cimd' ? config.cimd !== false : config.dcr !== false
}

/**
 * The RFC 8707 resources tokens may be issued for, canonical (`normalizeResource`): `oauthServer.resources`, the ones
 * modules registered (`addOAuthResource`) and `dynamicClients.defaultResource`, site paths resolved against the issuer.
 */
export function getOAuthResources(event: H3Event): string[] {
  const issuer = getOAuthIssuer(event)
  const config = useOAuthConfig()
  const listed = [...parseList(config.resources), ...(config.dynamicClients.defaultResource ? [config.dynamicClients.defaultResource] : [])]
  const resources = listed.map(resource => normalizeResource(resource, issuer))
  return [...new Set(resources.filter((resource): resource is string => !!resource))]
}

/** The resource a dynamic client's tokens are for when it names none: `dynamicClients.defaultResource`, else the first resource. */
export function getOAuthDefaultResource(event: H3Event): string | null {
  const configured = useOAuthConfig().dynamicClients.defaultResource
  if (configured) return normalizeResource(configured, getOAuthIssuer(event))
  return getOAuthResources(event)[0] ?? null
}

/**
 * The resource of an authorization request (RFC 8707). A named resource must be registered. A dynamic client that names
 * none gets the default resource, and is refused when there is none: its tokens must never reach the rest of the API.
 * Other clients without one keep their tokens as before (`aud` = the shared audience or the client).
 */
export function resolveOAuthRequestResource(event: H3Event, application: Pick<OAuthApplication, 'source'>, requested: string | undefined): { resource: string | null } | { error: string } {
  const resources = getOAuthResources(event)
  if (requested !== undefined) {
    const resource = normalizeResource(requested)
    if (!resource || !resources.includes(resource)) return { error: 'The requested resource is not served by this authorization server.' }
    return { resource }
  }
  if (!isOAuthDynamicSource(application.source)) return { resource: null }
  const fallback = getOAuthDefaultResource(event)
  return fallback ? { resource: fallback } : { error: 'This server has no resource for dynamically registered clients.' }
}
