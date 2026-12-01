import { getRequestURL, readRawBody, setResponseHeader } from 'h3'
import { apiError, idParams, notFound } from '@frigear-nu/module-kit/server'

// A provider's inbound webhook (Twilio's "A message comes in"). The provider's adapter verifies the request.
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const provider = (await smsListProviders()).find(item => item.id === id && item.type !== 'device')
  const adapter = provider ? smsAdapterOf(provider.type) : undefined
  if (!provider || !adapter?.inbound) throw notFound('No such SMS webhook.')
  if (!provider.enabled) throw apiError(503, 'provider_disabled', 'This provider is disabled.')
  const rawBody = (await readRawBody(event, 'utf8')) ?? ''
  if (rawBody.length > 64_000) throw apiError(413, 'too_large', 'The request is too large.')
  const url = getRequestURL(event, { xForwardedHost: true, xForwardedProto: true }).toString()
  const messages = await adapter.inbound(event, { provider, rawBody, url })
  let received = 0
  for (const message of messages) {
    const result = await smsReceive(event, { providerId: provider.id, ...message })
    if (result.status === 'received') received++
  }
  if (adapter.inboundResponse) {
    setResponseHeader(event, 'content-type', adapter.inboundResponse.contentType)
    return adapter.inboundResponse.body
  }
  return { received }
})
