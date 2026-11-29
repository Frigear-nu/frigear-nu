import { beforeEach, describe, expect, it, vi } from 'vitest'

// The limit other modules use for their own routes (OAuth client registration, token endpoint): its own counter, size
// and window, on the auth limits' store and switch.
const store = new Map<string, number>()
let failing = false
vi.mock('#auth/rate-limit-kv', () => ({
  kv: {
    get: async (key: string) => {
      if (failing) throw new Error('kv down')
      return store.get(key) ?? null
    },
    set: async (key: string, value: number) => void store.set(key, value),
  },
}))

let rateLimit: Record<string, unknown> = {}
let clientIp = '127.0.0.1'
const headers = new Map<string, unknown>()
vi.stubGlobal('useRuntimeConfig', () => ({ authentication: { rateLimit } }))
vi.stubGlobal('getRequestHeader', () => undefined)
vi.stubGlobal('getRequestIP', () => clientIp)
vi.stubGlobal('setResponseHeader', (_event: unknown, name: string, value: unknown) => void headers.set(name, value))

const { enforceAuthCustomRateLimit } = await import('../../src/runtime/server/utils/rate-limit')
const event = {} as never

beforeEach(() => {
  store.clear()
  headers.clear()
  failing = false
  clientIp = '127.0.0.1'
  rateLimit = { enabled: true, windowSeconds: 900, login: 10, loginIp: 100, requests: 30, ipHeader: '', xForwardedFor: false }
})

describe('enforceAuthCustomRateLimit', () => {
  it('refuses past max per client with 429 and retry-after', async () => {
    const options = { key: 'test:register', max: 2, windowSeconds: 3600 }
    await enforceAuthCustomRateLimit(event, options)
    await enforceAuthCustomRateLimit(event, options)
    await expect(enforceAuthCustomRateLimit(event, options)).rejects.toMatchObject({ statusCode: 429, data: { code: 'rate_limited' } })
    expect(Number(headers.get('retry-after'))).toBeGreaterThan(0)
    clientIp = '127.0.0.2'
    await expect(enforceAuthCustomRateLimit(event, options)).resolves.toBeUndefined()
  })

  it('shares one counter across clients with scope global', async () => {
    const options = { key: 'test:ceiling', max: 1, windowSeconds: 86400, scope: 'global' as const }
    await enforceAuthCustomRateLimit(event, options)
    clientIp = '127.0.0.2'
    await expect(enforceAuthCustomRateLimit(event, options)).rejects.toMatchObject({ statusCode: 429 })
  })

  it('keeps its counter apart from other keys', async () => {
    await enforceAuthCustomRateLimit(event, { key: 'a', max: 1, windowSeconds: 60 })
    await expect(enforceAuthCustomRateLimit(event, { key: 'b', max: 1, windowSeconds: 60 })).resolves.toBeUndefined()
  })

  it('skips the limit while the store fails, unless it fails closed', async () => {
    failing = true
    await expect(enforceAuthCustomRateLimit(event, { key: 'open', max: 1, windowSeconds: 60 })).resolves.toBeUndefined()
    await expect(enforceAuthCustomRateLimit(event, { key: 'closed', max: 1, windowSeconds: 60, failClosed: true })).rejects.toMatchObject({ statusCode: 503 })
  })

  it('counts nothing with the limits off or max 0', async () => {
    rateLimit.enabled = false
    await enforceAuthCustomRateLimit(event, { key: 'off', max: 1, windowSeconds: 60 })
    rateLimit.enabled = true
    await enforceAuthCustomRateLimit(event, { key: 'zero', max: 0, windowSeconds: 60 })
    expect(store.size).toBe(0)
  })
})
