import { afterEach, describe, expect, it } from 'vitest'
import { createStorage } from 'unstorage'
import cloudflareCache from '../server/storage/cloudflare-cache'

const scope = globalThis as unknown as Record<string, unknown>

function fakeCache() {
  const entries = new Map<string, { body: string, cacheControl: string | null }>()
  return {
    entries,
    async match(url: string) {
      const entry = entries.get(url)
      return entry ? new Response(entry.body) : undefined
    },
    async put(url: string, response: Response) {
      entries.set(url, { body: await response.text(), cacheControl: response.headers.get('cache-control') })
    },
    async delete(url: string) {
      return entries.delete(url)
    },
  }
}

function fakeKV() {
  const entries = new Map<string, { value: string, expirationTtl?: number }>()
  return {
    entries,
    async get(key: string) {
      return entries.get(key)?.value ?? null
    },
    async put(key: string, value: string, options?: { expirationTtl?: number }) {
      entries.set(key, { value, expirationTtl: options?.expirationTtl })
    },
    async delete(key: string) {
      entries.delete(key)
    },
  }
}

afterEach(() => {
  delete scope.caches
  delete scope.KV
})

describe('cloudflare-cache driver, Cache API backend', () => {
  it('stores, reads and removes an entry with the ttl of the write', async () => {
    const cache = fakeCache()
    scope.caches = { default: cache, open: async () => cache }
    const storage = createStorage({ driver: cloudflareCache({ base: 'frigear' }) })

    await storage.setItem('nitro:functions:summary:all.json', { count: 3 }, { ttl: 60 })
    const [url, entry] = [...cache.entries][0]!
    expect(url).toBe('https://cache.internal/frigear/nitro/functions/summary/all.json')
    expect(entry.cacheControl).toBe('max-age=60')
    expect(await storage.getItem('nitro:functions:summary:all.json')).toEqual({ count: 3 })
    expect(await storage.hasItem('nitro:functions:summary:all.json')).toBe(true)

    await storage.removeItem('nitro:functions:summary:all.json')
    expect(await storage.getItem('nitro:functions:summary:all.json')).toBeNull()
  })

  it('uses the default ttl when the write carries none', async () => {
    const cache = fakeCache()
    scope.caches = { default: cache, open: async () => cache }
    const storage = createStorage({ driver: cloudflareCache({ ttl: 120 }) })
    await storage.setItem('a', 'b')
    expect([...cache.entries.values()][0]!.cacheControl).toBe('max-age=120')
  })

  it('opens a named cache', async () => {
    const named = fakeCache()
    scope.caches = { default: fakeCache(), open: async (name: string) => (name === 'app' ? named : fakeCache()) }
    const storage = createStorage({ driver: cloudflareCache({ name: 'app' }) })
    await storage.setItem('a', 'b')
    expect(named.entries.size).toBe(1)
  })
})

describe('cloudflare-cache driver, KV backend', () => {
  it('writes to the binding with at least 60 s', async () => {
    const kv = fakeKV()
    scope.KV = kv
    const storage = createStorage({ driver: cloudflareCache({ backend: 'kv', binding: 'KV', base: 'cache' }) })

    await storage.setItem('summary', { count: 1 }, { ttl: 30 })
    expect(kv.entries.get('cache:summary')?.expirationTtl).toBe(60)
    expect(await storage.getItem('summary')).toEqual({ count: 1 })
    await storage.removeItem('summary')
    expect(kv.entries.size).toBe(0)
  })
})

describe('cloudflare-cache driver without a Workers runtime', () => {
  it('falls back to memory', async () => {
    const storage = createStorage({ driver: cloudflareCache() })
    await storage.setItem('a', 'b')
    expect(await storage.getItem('a')).toBe('b')
    expect(await storage.getKeys()).toEqual([])
  })
})
