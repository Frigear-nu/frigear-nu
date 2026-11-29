import { z } from 'zod'
import type { OAuthClientRegistrationDto } from '../../../../types'
import { normalizeDcrMetadata } from '../../../utils'

const DAY = 24 * 60 * 60

// RFC 7591 dynamic client registration, for MCP clients that cannot use a Client ID Metadata Document. Anonymous, so:
// counted per client IP first (fail closed), redirect URIs only on the allowlist, and identical metadata returns the
// client registered before instead of a new row. Only new clients count against the daily ceiling. Every client is
// public (PKCE, `none`), unlisted and limited to a resource; there is no management endpoint (RFC 7592).
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'Pragma', 'no-cache')
  const config = getOAuthDynamicClientsConfig()
  // Off, or nothing a dynamic client could get tokens for (no resource registered): no registration.
  if (!config.dcr || !getOAuthDefaultResource(event)) return oauthError(event, 404, 'not_found', 'Dynamic client registration is turned off on this server.')

  await enforceAuthCustomRateLimit(event, { key: 'oauth:register', ...config.registerRateLimit, failClosed: true })

  if (!/^application\/json\s*(?:;|$)/i.test(getRequestHeader(event, 'content-type') ?? '')) {
    return oauthError(event, 400, 'invalid_client_metadata', 'The registration must be sent as application/json.')
  }
  let body: Record<string, unknown>
  try {
    body = await readValidatedBody(event, z.record(z.string(), z.unknown()).parse)
  }
  catch {
    return oauthError(event, 400, 'invalid_client_metadata', 'The registration must be a JSON object.')
  }
  const result = normalizeDcrMetadata(body, config.allowedHosts)
  if (!result.ok) return oauthError(event, 400, result.error, result.description)

  const metadataHash = await oauthDcrMetadataHash(result.metadata)
  let row = await findOAuthDcrClient(metadataHash)
  if (row && !row.isActive) return oauthError(event, 400, 'invalid_client_metadata', 'A client with this metadata was disabled on this server.')
  if (!row) {
    await enforceAuthCustomRateLimit(event, { key: 'oauth:register-daily', max: config.dailyCeiling, windowSeconds: DAY, scope: 'global', failClosed: true })
    row = await insertOAuthDcrClient(result.metadata, metadataHash)
  }
  setResponseStatus(event, 201)
  return toOAuthRegistrationDto(row) satisfies OAuthClientRegistrationDto
})
