import { getScope } from '../shared/cached-fetch-storage'
import { announcePreload } from '../shared/preload-pending'
import { clearCachedFetch, primeCachedFetch } from './useCachedFetch'
import { $fetch, useNuxtApp, useRequestFetch, useState } from '#imports'

/** What the app knows about an area's last preload: when it loaded and which keys it primed. */
export interface PreloadState {
  at: number
  keys: string[]
}

export interface LoadPreloadOptions {
  /**
   * How long (ms) a preload counts as fresh: entering the area again within it makes no request. Keep it at or below
   * the `ttl` of the composables it primes, so they always find their entry fresh. Default one minute.
   */
  ttl?: number
  /** The area's preload route, when its owner mounted it elsewhere. Default `/api/<area>/preload`. */
  url?: string
  /**
   * The keys the preload answers, for an area that does not wait for it in the browser (`void loadPreload(...)` while the
   * page opens): a `useCachedFetch` of one of them that mounts meanwhile takes its data from this request instead of
   * sending its own, and falls back to its own when the preload fails or leaves the key out.
   */
  keys?: readonly string[]
}

export const PRELOAD_TTL_MS = 60 * 1000

const stateKey = (area: string) => `ui:preload:${area}`
const inFlight = new Map<string, Promise<void>>()

/** The last preload of `area` (`null` before the first, after `resetPreload` or when it failed). */
export const usePreloadState = (area: string) => useState<PreloadState | null>(stateKey(area), () => null)

/**
 * Load an area's preload in one request (`GET /api/<area>/preload`, served by the area's owner through
 * `servePreloadArea`) and prime the `useCachedFetch` entry of every key it returns, so the modules' composables
 * (`useMyTickets()`, `useSubscription()`, ...) render without a request of their own. Call it from a route middleware
 * of the area: it runs before the page's components set up, on the server and on every client navigation.
 *
 * - Server: the data goes into the payload, used by the server render and by hydration.
 * - Hydration: the payload entries are remembered for later navigation; nothing is fetched.
 * - Client navigation: fetches again only when the last preload is older than `ttl`.
 *
 * Never throws: when the request fails (or leaves a key out) the composables fetch from their own endpoints.
 */
export async function loadPreload(area: string, options: LoadPreloadOptions = {}): Promise<void> {
  const nuxtApp = useNuxtApp()
  const state = usePreloadState(area)
  const ttl = options.ttl ?? PRELOAD_TTL_MS
  const url = options.url ?? `/api/${area}/preload`

  if (import.meta.client) {
    if (nuxtApp.isHydrating && nuxtApp.payload.serverRendered) {
      // The server loaded it for this page: remember what it put in the payload, for the pages visited next.
      if (!state.value) return
      for (const key of state.value.keys) {
        const data = nuxtApp.payload.data[key]
        if (data !== undefined) primeCachedFetch(key, data)
      }
      state.value = { ...state.value, at: Date.now() }
      return
    }
    if (state.value && Date.now() - state.value.at < ttl) return
    const pending = inFlight.get(area)
    if (pending) return pending
  }

  const owner = import.meta.client ? getScope() : undefined
  const run = async (): Promise<Record<string, unknown> | undefined> => {
    try {
      // On the server `useRequestFetch` forwards the visitor's cookie and calls the route in-process.
      const fetcher = import.meta.server ? useRequestFetch() : $fetch
      const data = await fetcher<Record<string, unknown>>(url)
      // Signed out (or someone else signed in) meanwhile: not this user's data.
      if (import.meta.client && getScope() !== owner) return undefined
      // The Nuxt context does not survive the `await`; `primeCachedFetch` needs it.
      nuxtApp.runWithContext(() => {
        for (const [key, value] of Object.entries(data)) primeCachedFetch(key, value)
      })
      state.value = { at: Date.now(), keys: Object.keys(data) }
      return data
    }
    catch (error) {
      if (import.meta.dev) console.warn(`[ui] preload "${area}" failed, the pages load their own data:`, error)
      return undefined
    }
  }

  if (import.meta.server) {
    await run()
    return
  }
  const answer = run()
  if (options.keys?.length) announcePreload(options.keys, answer)
  const promise = answer.then(() => undefined).finally(() => inFlight.delete(area))
  inFlight.set(area, promise)
  return promise
}

/**
 * Forget an area's preload and the cache entries it primed, so the next visit loads them again. Call it when the data
 * no longer belongs to the visitor (signing in or out).
 */
export function resetPreload(area: string) {
  const state = usePreloadState(area)
  if (state.value?.keys.length) clearCachedFetch(state.value.keys)
  state.value = null
}
