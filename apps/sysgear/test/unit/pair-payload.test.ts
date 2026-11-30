import { describe, expect, it } from 'vitest'
import { isDevelopmentHost, normalizeServer, parsePairPayload, sameServer } from '../../app/utils/pair-payload'

const code = 'Q2x1ZS1jb2RlLW9mLTMyLWNoYXJzLWxvbmc'

describe('parsePairPayload', () => {
  it('reads the QR of the admin', () => {
    const text = JSON.stringify({ server: 'https://frigear-nu.frigear.workers.dev', code, purpose: 'pair' })
    expect(parsePairPayload(text)).toEqual({ ok: true, payload: { server: 'https://frigear-nu.frigear.workers.dev', code, purpose: 'pair' } })
  })

  it('keeps only the origin of the server', () => {
    const result = parsePairPayload(JSON.stringify({ server: 'https://example.org/some/path/?x=1', code, purpose: 'unlock' }))
    expect(result).toEqual({ ok: true, payload: { server: 'https://example.org', code, purpose: 'unlock' } })
  })

  it('takes a code without purpose as a pairing code', () => {
    const result = parsePairPayload(JSON.stringify({ server: 'https://example.org', code }))
    expect(result.ok && result.payload.purpose).toBe('pair')
  })

  it('rejects what is not JSON, or not an object', () => {
    expect(parsePairPayload('https://example.org')).toEqual({ ok: false, error: 'not_json' })
    expect(parsePairPayload('[1, 2]')).toEqual({ ok: false, error: 'not_json' })
    expect(parsePairPayload('null')).toEqual({ ok: false, error: 'not_json' })
  })

  it('rejects other JSON QR codes', () => {
    expect(parsePairPayload(JSON.stringify({ id: 'frigear-id', token: 'x' }))).toEqual({ ok: false, error: 'not_pairing' })
  })

  it('rejects plain http to a public host, and other schemes', () => {
    expect(parsePairPayload(JSON.stringify({ server: 'http://example.org', code }))).toEqual({ ok: false, error: 'bad_server' })
    expect(parsePairPayload(JSON.stringify({ server: 'javascript:alert(1)', code }))).toEqual({ ok: false, error: 'bad_server' })
    expect(parsePairPayload(JSON.stringify({ server: 'https://user:pass@example.org', code }))).toEqual({ ok: false, error: 'bad_server' })
    expect(parsePairPayload(JSON.stringify({ server: 42, code }))).toEqual({ ok: false, error: 'bad_server' })
  })

  it('allows plain http to a development server on the LAN', () => {
    const result = parsePairPayload(JSON.stringify({ server: 'http://192.168.1.20:3000', code }))
    expect(result).toEqual({ ok: true, payload: { server: 'http://192.168.1.20:3000', code, purpose: 'pair' } })
  })

  it('rejects short or odd codes and unknown purposes', () => {
    expect(parsePairPayload(JSON.stringify({ server: 'https://example.org', code: 'short' }))).toEqual({ ok: false, error: 'bad_code' })
    expect(parsePairPayload(JSON.stringify({ server: 'https://example.org', code: `${code} x` }))).toEqual({ ok: false, error: 'bad_code' })
    expect(parsePairPayload(JSON.stringify({ server: 'https://example.org', code, purpose: 'admin' }))).toEqual({ ok: false, error: 'bad_purpose' })
  })

  it('tells a code of the other purpose apart', () => {
    const unlock = JSON.stringify({ server: 'https://example.org', code, purpose: 'unlock' })
    expect(parsePairPayload(unlock, 'pair')).toEqual({ ok: false, error: 'wrong_purpose' })
    expect(parsePairPayload(unlock, 'unlock').ok).toBe(true)
  })
})

describe('servers', () => {
  it('knows development hosts', () => {
    for (const host of ['localhost', 'app.localhost', 'mac.local', '127.0.0.1', '10.0.2.2', '192.168.0.5', '172.20.1.1', '[::1]']) {
      expect(isDevelopmentHost(host), host).toBe(true)
    }
    for (const host of ['example.org', '8.8.8.8', '172.32.0.1', '192.169.0.1', '1.2.3']) {
      expect(isDevelopmentHost(host), host).toBe(false)
    }
  })

  it('normalizes and compares origins', () => {
    expect(normalizeServer(' https://Example.org/ ')).toBe('https://example.org')
    expect(normalizeServer('')).toBeNull()
    expect(sameServer('https://example.org', 'https://example.org/api/sms')).toBe(true)
    expect(sameServer('https://example.org', 'https://evil.example')).toBe(false)
    expect(sameServer('http://example.org', 'http://example.org')).toBe(false)
  })
})
