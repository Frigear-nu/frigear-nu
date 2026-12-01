import { describe, expect, it } from 'vitest'
import { eventGrantAdmits, eventGrantSchema } from '../../src/runtime/utils/grants'
import type { EventGrantTicket } from '../../src/runtime/utils/grants'

const ticket = (overrides: Partial<EventGrantTicket> = {}): EventGrantTicket => ({
  eventId: 'evn_1',
  ticketTypeId: 'ttp_a',
  status: 'paid',
  checkedInAt: null,
  ...overrides,
})

describe('event grant kind', () => {
  it('accepts an event, a status and ticket types, and nothing else', () => {
    expect(eventGrantSchema.parse({ kind: 'event', eventId: 'evn_1' })).toEqual({ kind: 'event', eventId: 'evn_1' })
    expect(eventGrantSchema.parse({ kind: 'event', eventId: ' evn_1 ', status: 'checked-in', ticketTypeIds: ['ttp_a'] }))
      .toEqual({ kind: 'event', eventId: 'evn_1', status: 'checked-in', ticketTypeIds: ['ttp_a'] })
    expect(eventGrantSchema.safeParse({ kind: 'event', eventId: '' }).success).toBe(false)
    expect(eventGrantSchema.safeParse({ kind: 'event', eventId: 'evn_1', status: 'refunded' }).success).toBe(false)
    expect(eventGrantSchema.safeParse({ kind: 'event', eventId: 'evn_1', extra: true }).success).toBe(false)
    expect(eventGrantSchema.safeParse({ kind: 'team', eventId: 'evn_1' }).success).toBe(false)
    expect(eventGrantSchema.safeParse({ kind: 'event', eventId: 'evn_1', ticketTypeIds: Array.from({ length: 51 }, (_, i) => `t${i}`) }).success).toBe(false)
  })

  it('admits paid tickets to the event only', () => {
    const grant = { kind: 'event' as const, eventId: 'evn_1' }
    expect(eventGrantAdmits(grant, ticket())).toBe(true)
    expect(eventGrantAdmits(grant, ticket({ checkedInAt: new Date() }))).toBe(true)
    for (const status of ['pending', 'cancelled', 'refunded', 'expired']) expect(eventGrantAdmits(grant, ticket({ status }))).toBe(false)
    expect(eventGrantAdmits(grant, ticket({ eventId: 'evn_2' }))).toBe(false)
  })

  it('narrows to checked in, not checked in and ticket types', () => {
    const checkedIn = ticket({ checkedInAt: '2026-12-01T18:00:00.000Z' })
    expect(eventGrantAdmits({ kind: 'event', eventId: 'evn_1', status: 'checked-in' }, checkedIn)).toBe(true)
    expect(eventGrantAdmits({ kind: 'event', eventId: 'evn_1', status: 'checked-in' }, ticket())).toBe(false)
    expect(eventGrantAdmits({ kind: 'event', eventId: 'evn_1', status: 'not-checked-in' }, ticket())).toBe(true)
    expect(eventGrantAdmits({ kind: 'event', eventId: 'evn_1', status: 'not-checked-in' }, checkedIn)).toBe(false)
    expect(eventGrantAdmits({ kind: 'event', eventId: 'evn_1', ticketTypeIds: ['ttp_b'] }, ticket())).toBe(false)
    expect(eventGrantAdmits({ kind: 'event', eventId: 'evn_1', ticketTypeIds: ['ttp_a', 'ttp_b'] }, ticket())).toBe(true)
    // An empty list names no ticket type in particular: every one counts.
    expect(eventGrantAdmits({ kind: 'event', eventId: 'evn_1', ticketTypeIds: [] }, ticket())).toBe(true)
  })
})
