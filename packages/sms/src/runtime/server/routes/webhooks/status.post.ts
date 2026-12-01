import { getRequestURL, readRawBody } from 'h3'
import { apiError, idParams, notFound } from '@frigear-nu/module-kit/server'

// A provider's delivery reports. The provider's adapter verifies the request.
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const provider = (await smsListProviders()).find(item => item.id === id && item.type !== 'device')
  const adapter = provider ? smsAdapterOf(provider.type) : undefined
  if (!provider || !adapter?.status) throw notFound('No such SMS webhook.')
  const rawBody = (await readRawBody(event, 'utf8')) ?? ''
  if (rawBody.length > 64_000) throw apiError(413, 'too_large', 'The request is too large.')
  const url = getRequestURL(event, { xForwardedHost: true, xForwardedProto: true }).toString()
  const updates = await adapter.status(event, { provider, rawBody, url })
  return { applied: await smsApplyStatus(provider.id, updates) }
})
