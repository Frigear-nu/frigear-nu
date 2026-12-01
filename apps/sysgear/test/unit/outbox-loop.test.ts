import { describe, expect, it, vi } from 'vitest'
import { createOutboxLoop, nextDelay } from '../../app/utils/outbox-loop'
import type { OutboxItem, SendOutcome } from '../../app/utils/outbox-loop'

const item = (id: string): OutboxItem => ({ id, to: '+4512345678', body: `Hello ${id}`, from: '+4587654321', numberId: 'smn_1', simSubscriptionId: 1 })
const options = { limit: 10, intervalMs: 20_000, maxBackoffMs: 300_000 }

describe('nextDelay', () => {
  it('waits the interval while all is well', () => {
    expect(nextDelay({ errors: 0, claimed: 3, limit: 10 }, options)).toBe(20_000)
  })

  it('goes again at once after a full claim', () => {
    expect(nextDelay({ errors: 0, claimed: 10, limit: 10 }, options)).toBe(0)
  })

  it('backs off after failed claims, up to the maximum', () => {
    expect(nextDelay({ errors: 1, claimed: 0, limit: 10 }, options)).toBe(40_000)
    expect(nextDelay({ errors: 3, claimed: 0, limit: 10 }, options)).toBe(160_000)
    expect(nextDelay({ errors: 50, claimed: 0, limit: 10 }, options)).toBe(300_000)
  })
})

describe('createOutboxLoop', () => {
  it('sends each claimed message in order and reports it', async () => {
    const sent: string[] = []
    const reports: [string, SendOutcome][] = []
    const loop = createOutboxLoop({
      claim: async () => [item('a'), item('b')],
      send: async (message) => {
        sent.push(message.id)
        return { status: 'sent' }
      },
      report: async (id, outcome) => void reports.push([id, outcome]),
    })
    const tick = await loop.runOnce()
    expect(sent).toEqual(['a', 'b'])
    expect(reports).toEqual([['a', { status: 'sent' }], ['b', { status: 'sent' }]])
    expect(tick).toMatchObject({ claimed: 2, sent: 2, failed: 0, reportErrors: 0 })
  })

  it('asks for at most `limit` messages', async () => {
    const claim = vi.fn(async () => [])
    await createOutboxLoop({ claim, send: async () => ({ status: 'sent' }), report: async () => {} }, { limit: 7 }).runOnce()
    expect(claim).toHaveBeenCalledWith(7)
  })

  it('reports a send that throws as failed, and carries on', async () => {
    const reports: [string, SendOutcome][] = []
    const loop = createOutboxLoop({
      claim: async () => [item('a'), item('b')],
      send: async (message) => {
        if (message.id === 'a') throw new Error('no_service')
        return { status: 'sent' }
      },
      report: async (id, outcome) => void reports.push([id, outcome]),
    })
    const tick = await loop.runOnce()
    expect(reports).toEqual([['a', { status: 'failed', error: 'no_service' }], ['b', { status: 'sent' }]])
    expect(tick).toMatchObject({ sent: 1, failed: 1 })
  })

  it('counts reports that fail without stopping', async () => {
    const send = vi.fn(async (): Promise<SendOutcome> => ({ status: 'sent' }))
    const loop = createOutboxLoop({
      claim: async () => [item('a'), item('b')],
      send,
      report: async () => {
        throw new Error('offline')
      },
    })
    const tick = await loop.runOnce()
    expect(send).toHaveBeenCalledTimes(2)
    expect(tick.reportErrors).toBe(2)
  })

  it('never throws on a failed claim, and counts the errors in a row', async () => {
    let fail = true
    const loop = createOutboxLoop({
      claim: async () => {
        if (fail) throw new Error('offline')
        return []
      },
      send: async () => ({ status: 'sent' }),
      report: async () => {},
    })
    const first = await loop.runOnce()
    expect(first.error).toBeInstanceOf(Error)
    await loop.runOnce()
    expect(loop.errors).toBe(2)
    fail = false
    await loop.runOnce()
    expect(loop.errors).toBe(0)
  })

  it('runs one round at a time', async () => {
    let release!: () => void
    const claim = vi.fn(() => new Promise<OutboxItem[]>(resolve => (release = () => resolve([]))))
    const loop = createOutboxLoop({ claim, send: async () => ({ status: 'sent' }), report: async () => {} })
    const a = loop.runOnce()
    const b = loop.runOnce()
    release()
    expect(await a).toBe(await b)
    expect(claim).toHaveBeenCalledTimes(1)
  })

  it('loops with the wait in between, wakes early, and stops', async () => {
    const waits: number[] = []
    let rounds = 0
    let wakeUp: (() => void) | undefined
    const loop = createOutboxLoop({
      claim: async () => {
        rounds++
        return []
      },
      send: async () => ({ status: 'sent' }),
      report: async () => {},
      sleep: (ms, signal) => new Promise<void>((resolve) => {
        waits.push(ms)
        wakeUp = resolve
        signal.addEventListener('abort', () => resolve(), { once: true })
      }),
    })
    loop.start()
    await vi.waitFor(() => expect(waits).toEqual([20_000]))
    loop.wake()
    await vi.waitFor(() => expect(rounds).toBe(2))
    await vi.waitFor(() => expect(waits).toHaveLength(2))
    wakeUp?.()
    await vi.waitFor(() => expect(rounds).toBe(3))
    loop.stop()
    expect(loop.running).toBe(false)
    const after = rounds
    wakeUp?.()
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(rounds).toBe(after)
  })

  it('tells listeners about each round', async () => {
    const loop = createOutboxLoop({ claim: async () => [item('a')], send: async () => ({ status: 'failed', error: 'cancelled_on_phone' }), report: async () => {} })
    const ticks: number[] = []
    loop.onTick(tick => ticks.push(tick.failed))
    await loop.runOnce()
    expect(ticks).toEqual([1])
  })
})
