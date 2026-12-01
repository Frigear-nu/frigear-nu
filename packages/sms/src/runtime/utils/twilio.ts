// Twilio's request signature (`X-Twilio-Signature`): HMAC-SHA1 with the auth token over the full URL followed by every
// POST parameter, sorted by name, as `name` + `value`; base64. Web Crypto only, so it runs on Workers.

const encoder = new TextEncoder()

function base64(bytes: ArrayBuffer): string {
  let binary = ''
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** The form parameters of a `application/x-www-form-urlencoded` body, as Twilio posts them. */
export function parseTwilioForm(rawBody: string): Record<string, string> {
  const params: Record<string, string> = {}
  for (const [key, value] of new URLSearchParams(rawBody)) params[key] = value
  return params
}

/** The signature Twilio sends for `url` and `params`. */
export async function twilioSignature(authToken: string, url: string, params: Record<string, string>): Promise<string> {
  const data = url + Object.keys(params).sort().map(key => key + params[key]).join('')
  const key = await crypto.subtle.importKey('raw', encoder.encode(authToken), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
  return base64(await crypto.subtle.sign('HMAC', key, encoder.encode(data)))
}

/** Compares in constant time for equal lengths. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index)
  return diff === 0
}

/** Whether `signature` is Twilio's for this request. */
export async function verifyTwilioSignature(authToken: string, url: string, params: Record<string, string>, signature: string | null | undefined): Promise<boolean> {
  if (!authToken || !signature) return false
  return sameText(await twilioSignature(authToken, url, params), signature)
}

/** Twilio's message statuses, as the outbox knows them. `undefined`: not a final or useful one (`accepted`, `sending`). */
export function twilioStatus(status: string | undefined): 'sent' | 'delivered' | 'failed' | undefined {
  switch (status) {
    case 'sent': return 'sent'
    case 'delivered': return 'delivered'
    case 'failed':
    case 'undelivered':
    case 'canceled':
      return 'failed'
    default: return undefined
  }
}
