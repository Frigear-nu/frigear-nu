import type { H3Event } from 'h3'
import { createError, getRequestHeader } from 'h3'
import { defineSmsProvider } from '../utils'
import { parseTwilioForm, twilioStatus, verifyTwilioSignature } from '../utils/twilio'
import type { SmsProviderRuntime } from '../../types'

// Twilio over its REST API with `fetch` and Basic auth (no SDK). Inbound and status webhooks are checked against
// `X-Twilio-Signature` (HMAC-SHA1 with the auth token, Web Crypto). Point the number's "A message comes in" webhook at
// `POST /api/sms/webhooks/<providerId>/inbound`; delivery reports come to `.../status` by themselves.

const API = 'https://api.twilio.com/2010-04-01'

const authOf = (provider: SmsProviderRuntime) => `Basic ${btoa(`${provider.config.accountSid}:${provider.secrets.authToken}`)}`

function readCost(price: unknown, unit: unknown) {
  if (typeof price !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(price) || typeof unit !== 'string' || !/^[a-z]{3}$/i.test(unit)) return undefined
  return { price, currency: unit.toUpperCase() }
}

async function messageCost(provider: SmsProviderRuntime, params: Record<string, string>) {
  const reported = readCost(params.Price, params.PriceUnit)
  if (reported) return reported
  // Signed webhooks often omit billing fields; the message resource can report them after sending or receipt.
  const resource = `${API}/Accounts/${encodeURIComponent(provider.config.accountSid ?? '')}/Messages/${encodeURIComponent(params.MessageSid!)}.json`
  const response = await fetch(resource, { headers: { authorization: authOf(provider) }, signal: AbortSignal.timeout(5000) }).catch(() => undefined)
  if (!response?.ok) return undefined
  const data = await response.json().catch(() => null) as { price?: string, price_unit?: string } | null
  return readCost(data?.price, data?.price_unit)
}

/** The form parameters of a request Twilio signed; 401 `invalid_signature` otherwise. */
async function verified(event: H3Event, provider: SmsProviderRuntime, url: string, rawBody: string) {
  const params = parseTwilioForm(rawBody)
  const ok = await verifyTwilioSignature(provider.secrets.authToken ?? '', url, params, getRequestHeader(event, 'x-twilio-signature'))
  if (!ok) throw createError({ statusCode: 401, statusMessage: 'The Twilio signature does not match.', data: { code: 'invalid_signature' } })
  return params
}

export default defineSmsProvider({
  async send({ provider, number, message, statusUrl }) {
    const form = new URLSearchParams({ To: message.to, Body: message.body })
    if (provider.config.messagingServiceSid) form.set('MessagingServiceSid', provider.config.messagingServiceSid)
    if (!provider.config.messagingServiceSid || (number.number && !number.number.startsWith('+'))) form.set('From', number.number ?? '')
    if (statusUrl) form.set('StatusCallback', statusUrl)
    const response = await fetch(`${API}/Accounts/${encodeURIComponent(provider.config.accountSid ?? '')}/Messages.json`, {
      method: 'POST',
      headers: { 'authorization': authOf(provider), 'content-type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    })
    const data = await response.json().catch(() => ({})) as { sid?: string, message?: string, code?: number, price?: string, price_unit?: string }
    if (!response.ok || !data.sid) throw new Error(`Twilio ${response.status}${data.code ? ` (${data.code})` : ''}: ${data.message ?? 'the message was refused'}`)
    return { externalId: data.sid, cost: readCost(data.price, data.price_unit) }
  },

  async inbound(event, { provider, rawBody, url }) {
    const params = await verified(event, provider, url, rawBody)
    if (!params.MessageSid || !params.From || !params.To) return []
    return [{ externalId: params.MessageSid, from: params.From, to: params.To, cost: await messageCost(provider, params), body: params.Body ?? '' }]
  },

  // An empty TwiML answer: no automatic reply.
  inboundResponse: { contentType: 'text/xml', body: '<?xml version="1.0" encoding="UTF-8"?><Response></Response>' },

  async status(event, { provider, rawBody, url }) {
    const params = await verified(event, provider, url, rawBody)
    const status = twilioStatus(params.MessageStatus ?? params.SmsStatus)
    if (!params.MessageSid || !status) return []
    const cost = await messageCost(provider, params)
    return [{ externalId: params.MessageSid, status, cost, ...(params.ErrorCode ? { error: `Twilio error ${params.ErrorCode}` } : {}) }]
  },

  async verify(provider) {
    const response = await fetch(`${API}/Accounts/${encodeURIComponent(provider.config.accountSid ?? '')}.json`, { headers: { authorization: authOf(provider) } })
    if (response.ok) return
    return response.status === 401 ? 'Twilio refused the account SID or auth token.' : `Twilio answered ${response.status}.`
  },
})
