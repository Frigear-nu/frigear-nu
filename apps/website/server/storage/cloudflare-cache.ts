import { defineDriver, type Driver } from 'unstorage'
import memoryDriver from 'unstorage/drivers/memory'

// The Nitro `cache` mount in production (nuxt.config.ts). unstorage 1.x has no Cache API driver (it ships in v2 as
// `cloudflare-cache-binding`), so this is a small one of our own.
//
// - `backend: 'cache'` (custom domain): the Cloudflare Cache API, cached in the data centre that served the request.
//   It cannot list keys, so `getKeys` is empty and `clear` does nothing. `removeItem` clears the local copy only.
// - `backend: 'kv'` (*.workers.dev, where Cache API writes are ignored): the KV binding, global, at least 60 s.
//
// Every write expires: the ttl Nitro passes (`maxAge` of a non-swr cached function), else `ttl` from the options.
// Without a Workers runtime (no `caches` or binding) it falls back to memory.

export interface CloudflareCacheOptions {
  backend?: 'cache' | 'kv'
  /** KV binding name for `backend: 'kv'`. */
  binding?: string
  /** Named cache (`caches.open(name)`) instead of `caches.default`. */
  name?: string
  /** Prefix for every key. */
  base?: string
  /** Default ttl in seconds when the write carries none. */
  ttl?: number
}

interface WorkersCache {
  match: (request: string) => Promise<Response | undefined>
  put: (request: string, response: Response) => Promise<void>
  delete: (request: string) => Promise<boolean>
}

interface WorkersCacheStorage {
  default?: WorkersCache
  open: (name: string) => Promise<WorkersCache>
}

interface KVBinding {
  get: (key: string) => Promise<string | null>
  put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>
  delete: (key: string) => Promise<void>
}

const DRIVER_NAME = 'cloudflare-cache'
const KV_MIN_TTL = 60

export default defineDriver((opts: CloudflareCacheOptions = {}) => {
  const backend = opts.backend ?? 'cache'
  const defaultTtl = opts.ttl ?? 300
  const fallback = memoryDriver() as Driver
  const r = (key: string) => (opts.base ? `${opts.base}:${key}` : key)
  const url = (key: string) => `https://cache.internal/${r(key).split(':').map(encodeURIComponent).join('/')}`
  const ttlOf = (ttl: unknown) => (typeof ttl === 'number' && ttl > 0 ? ttl : defaultTtl)

  let cachePromise: Promise<WorkersCache> | undefined
  function getCache(): Promise<WorkersCache> | undefined {
    const storage = (globalThis as { caches?: WorkersCacheStorage }).caches
    if (!storage || (!storage.default && !opts.name)) return undefined
    cachePromise ||= opts.name ? storage.open(opts.name) : Promise.resolve(storage.default as WorkersCache)
    return cachePromise
  }

  function getKV(): KVBinding | undefined {
    const name = opts.binding || 'KV'
    const scope = globalThis as unknown as Record<string, unknown> & { __env__?: Record<string, unknown> }
    const binding = (scope[name] || scope.__env__?.[name]) as KVBinding | undefined
    return binding && typeof binding.get === 'function' ? binding : undefined
  }

  // unstorage calls driver methods detached, so no `this` in here.
  async function getItem(key: string): Promise<string | null> {
    if (backend === 'kv') {
      const kv = getKV()
      return kv ? kv.get(r(key)) : fallback.getItem(key, {})
    }
    const cache = getCache()
    if (!cache) return fallback.getItem(key, {})
    const response = await (await cache).match(url(key))
    return response ? response.text() : null
  }

  return {
    name: DRIVER_NAME,
    options: opts,
    async hasItem(key) {
      return (await getItem(key)) !== null
    },
    getItem,
    async setItem(key, value, tOpts) {
      const ttl = ttlOf(tOpts?.ttl)
      if (backend === 'kv') {
        const kv = getKV()
        if (!kv) return fallback.setItem?.(key, value, {})
        return kv.put(r(key), value, { expirationTtl: Math.max(Math.ceil(ttl), KV_MIN_TTL) })
      }
      const cache = getCache()
      if (!cache) return fallback.setItem?.(key, value, {})
      await (await cache).put(url(key), new Response(value, {
        headers: { 'content-type': 'application/json', 'cache-control': `max-age=${Math.ceil(ttl)}` },
      }))
    },
    async removeItem(key) {
      if (backend === 'kv') {
        const kv = getKV()
        return kv ? kv.delete(r(key)) : fallback.removeItem?.(key, {})
      }
      const cache = getCache()
      if (!cache) return fallback.removeItem?.(key, {})
      await (await cache).delete(url(key))
    },
    // Neither the Cache API nor a cheap KV list fits here: cache entries are never enumerated.
    getKeys() {
      return []
    },
    clear() {},
  }
})
