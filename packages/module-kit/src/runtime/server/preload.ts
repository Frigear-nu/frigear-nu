import type { H3Event } from 'h3'
import { defineEventHandler, setResponseHeader } from 'h3'

/** One registered preload provider, as the area's route runs it. */
export interface PreloadProviderEntry {
  key: string
  handler: (event: H3Event) => unknown
}

/**
 * Run an area's preload providers side by side on `event` and collect `{ [key]: data }`. A provider that throws is left
 * out, so the client falls back to that module's own endpoint for it, and the rest still load:
 *
 * - a refusal (`4xx`: signed out, no permission) is expected for some visitors and only logged in development;
 * - anything else (`5xx`, a plain `Error`) is an incident and logged as an error.
 *
 * A provider that returns `undefined` is left out too.
 */
export async function runPreloadProviders(event: H3Event, area: string, providers: readonly PreloadProviderEntry[]): Promise<Record<string, unknown>> {
  const settled = await Promise.allSettled(providers.map(async provider => provider.handler(event)))
  const data: Record<string, unknown> = {}
  settled.forEach((result, index) => {
    const { key } = providers[index]!
    if (result.status === 'fulfilled') {
      if (result.value !== undefined) data[key] = result.value
      return
    }
    const reason = result.reason as { statusCode?: number, status?: number, message?: string } | undefined
    const status = reason?.statusCode ?? reason?.status
    if (status && status < 500) {
      if (import.meta.dev) console.debug(`[preload] "${key}" (${area}) skipped: ${status} ${reason?.message ?? ''}`.trim())
    }
    else {
      console.error(`[preload] "${key}" (${area}) failed:`, result.reason)
    }
  })
  return data
}

/**
 * The handler of an area's preload route (`GET /api/<area>/preload`), mounted by `servePreloadArea`. It does no
 * authentication of its own: each provider checks what it needs (`authorize(event, 'tickets:read')`), so a signed-out
 * visitor gets the area's shared keys only. The response depends on the caller, so it is never cached.
 */
export function createPreloadHandler(area: string, providers: readonly PreloadProviderEntry[]) {
  return defineEventHandler(async (event) => {
    setResponseHeader(event, 'cache-control', 'private, no-store')
    return runPreloadProviders(event, area, providers)
  })
}
