import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setScope } from '../../src/runtime/shared/cached-fetch-storage'
import { announcePreload, isPreloadAnnounced, takePreloaded } from '../../src/runtime/shared/preload-pending'

describe('preload answers waited for by useCachedFetch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setScope('user:1')
  })
  afterEach(() => {
    vi.runAllTimers()
    vi.useRealTimers()
  })

  it('hands a key its data once the running request lands, and only once', async () => {
    let land!: (data: Record<string, unknown>) => void
    announcePreload(['a', 'b'], new Promise(resolve => (land = resolve)))
    expect(isPreloadAnnounced('a')).toBe(true)
    expect(isPreloadAnnounced('other')).toBe(false)
    const waiting = takePreloaded('a')
    // A refresh meanwhile (or later) asks the server.
    expect(await takePreloaded('a')).toBeUndefined()
    land({ a: [1], b: [] })
    expect(await waiting).toEqual({ data: [1] })
    // A component that mounts after the response still finds it, an empty list included.
    expect(await takePreloaded('b')).toEqual({ data: [] })
  })

  it('leaves the component to its own request when the preload fails or has no such key', async () => {
    announcePreload(['a'], Promise.resolve({ b: 1 }))
    expect(await takePreloaded('a')).toBeUndefined()
    announcePreload(['a'], Promise.resolve(undefined))
    expect(await takePreloaded('a')).toBeUndefined()
    announcePreload(['a'], Promise.reject(new Error('offline')))
    expect(await takePreloaded('a')).toBeUndefined()
  })

  it('never hands one user\'s data to the next', async () => {
    announcePreload(['a'], Promise.resolve({ a: 'one' }))
    setScope('user:2')
    expect(await takePreloaded('a')).toBeUndefined()
  })

  it('forgets an answer nobody took', async () => {
    announcePreload(['a'], Promise.resolve({ a: 1 }))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(isPreloadAnnounced('a')).toBe(false)
  })
})
