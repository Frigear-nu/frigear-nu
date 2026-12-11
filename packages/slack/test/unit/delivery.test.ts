import { describe, expect, it, vi } from 'vitest'
import { createSlackExecutionContext, isSlackDuplicate, pickSlackWaitUntil, slackDedupeKey, slackEventIdentity, SLACK_DEDUPE_TTL_SECONDS } from '../../src/runtime/utils/delivery'
import { memoryStorage } from './helpers'

describe('retry dedupe', () => {
  it('reads the team and event id of Events API callbacks only', () => {
    expect(slackEventIdentity(JSON.stringify({ type: 'event_callback', event_id: 'Ev1', team_id: 'T1' }), 'application/json')).toEqual({ teamId: 'T1', eventId: 'Ev1' })
    expect(slackEventIdentity(JSON.stringify({ type: 'event_callback', event_id: 'Ev1', enterprise_id: 'E1' }), 'application/json; charset=utf-8')).toEqual({ teamId: 'E1', eventId: 'Ev1' })
    expect(slackEventIdentity(JSON.stringify({ type: 'url_verification', challenge: 'x' }), 'application/json')).toBeNull()
    expect(slackEventIdentity('command=/ping', 'application/x-www-form-urlencoded')).toBeNull()
    expect(slackEventIdentity('{', 'application/json')).toBeNull()
  })

  it('skips a retry of an event already taken, per team', async () => {
    const storage = memoryStorage()
    const event = { teamId: 'T1', eventId: 'Ev1' }
    expect(await isSlackDuplicate(storage, event, null, 1000)).toBe(false)
    expect(await isSlackDuplicate(storage, event, '1', 2000)).toBe(true)
    // The same event id in another workspace is another event.
    expect(await isSlackDuplicate(storage, { teamId: 'T2', eventId: 'Ev1' }, '1', 2000)).toBe(false)
    expect(slackDedupeKey(event)).toBe('events:T1:Ev1')
  })

  it('processes a retry of an unknown or expired event', async () => {
    const storage = memoryStorage()
    expect(await isSlackDuplicate(storage, { teamId: 'T1', eventId: 'Ev2' }, '1', 1000)).toBe(false)
    expect(await isSlackDuplicate(storage, { teamId: 'T1', eventId: 'Ev2' }, '2', 1000 + SLACK_DEDUPE_TTL_SECONDS * 1000 + 1)).toBe(false)
  })
})

describe('waitUntil choice', () => {
  it('prefers Cloudflare, then Nitro, else none', () => {
    const cloudflare = vi.fn()
    const nitro = vi.fn()
    const promise = Promise.resolve()
    pickSlackWaitUntil({ waitUntil: nitro, context: { cloudflare: { context: { waitUntil: cloudflare } } } })!(promise)
    expect(cloudflare).toHaveBeenCalledWith(promise)
    expect(nitro).not.toHaveBeenCalled()
    pickSlackWaitUntil({ waitUntil: nitro, context: {} })!(promise)
    expect(nitro).toHaveBeenCalledWith(promise)
    expect(pickSlackWaitUntil({ context: {} })).toBeNull()
  })

  it('awaits the work itself when there is no waitUntil, and logs failures', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const context = createSlackExecutionContext({ context: {} })
    let done = false
    context.waitUntil(new Promise<void>(resolve => setTimeout(() => {
      done = true
      resolve()
    }, 5)))
    context.waitUntil(Promise.reject(new Error('lazy failed')))
    await context.settle()
    expect(done).toBe(true)
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })

  it('hands the work to waitUntil when there is one', async () => {
    const handed: Promise<unknown>[] = []
    const context = createSlackExecutionContext({ waitUntil: (promise: Promise<unknown>) => handed.push(promise) })
    context.waitUntil(Promise.resolve(1))
    await context.settle()
    expect(handed).toHaveLength(1)
  })
})
