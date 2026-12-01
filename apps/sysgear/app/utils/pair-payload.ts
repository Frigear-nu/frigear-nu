// The QR code an admin shows in the website's admin (SMS → Phones → Pair / Unlock) holds JSON `{ server, code,
// purpose }` (`@frigear-nu/sms`'s `SmsPairingDto.qr`). Pure: no Nuxt, so the unit tests run it as is.

export type PairPurpose = 'pair' | 'unlock'

export interface PairPayload {
  /** The website's origin (`https://…`, no path), where the phone pairs and later calls `/api/sms/device/*`. */
  server: string
  /** The one-time code (10 minutes). */
  code: string
  purpose: PairPurpose
}

export type PairPayloadError
  /** Not JSON, or not an object. */
  = | 'not_json'
  /** JSON, but not one of ours (no `code` or `server`). */
    | 'not_pairing'
  /** `server` is not an absolute `https:` URL (plain `http:` only for a development server on the LAN). */
    | 'bad_server'
    | 'bad_code'
    | 'bad_purpose'
  /** A valid code of the other purpose than the one asked for (an unlock QR on the pair screen, say). */
    | 'wrong_purpose'

export type PairPayloadResult = { ok: true, payload: PairPayload } | { ok: false, error: PairPayloadError }

const CODE = /^[\w-]{16,200}$/

/** Hosts a development server runs on, where plain `http:` is allowed. */
export function isDevelopmentHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host === '::1') return true
  const parts = host.split('.').map(Number)
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [a, b] = parts as [number, number, number, number]
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
}

/**
 * The origin of a server URL, or `null` when it is not one the phone should talk to: `https:`, or `http:` to a
 * development host (localhost, a LAN address).
 */
export function normalizeServer(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  let url: URL
  try {
    url = new URL(value.trim())
  }
  catch {
    return null
  }
  if (url.username || url.password) return null
  if (url.protocol === 'https:') return url.origin
  if (url.protocol === 'http:' && isDevelopmentHost(url.hostname)) return url.origin
  return null
}

/** Whether two server URLs are the same origin (an unlock QR must come from the server the phone is paired with). */
export function sameServer(a: string, b: string): boolean {
  const left = normalizeServer(a)
  return !!left && left === normalizeServer(b)
}

/**
 * Reads a scanned QR code. `expect` rejects a valid code of the other purpose with `wrong_purpose`, so the pair screen
 * can say "this is an unlock code" instead of failing on the server.
 */
export function parsePairPayload(text: string, expect?: PairPurpose): PairPayloadResult {
  let data: unknown
  try {
    data = JSON.parse(text.trim())
  }
  catch {
    return { ok: false, error: 'not_json' }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'not_json' }
  const record = data as Record<string, unknown>
  if (!('code' in record) || !('server' in record)) return { ok: false, error: 'not_pairing' }

  const server = normalizeServer(record.server)
  if (!server) return { ok: false, error: 'bad_server' }
  const code = typeof record.code === 'string' ? record.code.trim() : ''
  if (!CODE.test(code)) return { ok: false, error: 'bad_code' }
  const purpose = record.purpose ?? 'pair'
  if (purpose !== 'pair' && purpose !== 'unlock') return { ok: false, error: 'bad_purpose' }
  if (expect && purpose !== expect) return { ok: false, error: 'wrong_purpose' }
  return { ok: true, payload: { server, code, purpose } }
}
