import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { campaignOwnerGrants, campaignOwnerVariableNames, campaignRelativeState, campaignTemplateIssues } from '@frigear-nu/campaigns/utils'
import { EVENTS_CAMPAIGN_TRIGGERS, eventsCampaignOwner, eventsCampaignOwnerResolved } from '../../src/runtime/campaigns-owner'
import { eventGrantSchema } from '../../src/runtime/utils/grants'

const row = {
  id: 'evn_1',
  slug: 'summer party',
  name: { en: 'Summer party', da: 'Sommerfest' },
  status: 'published',
  startsAt: new Date('2026-12-24T18:00:00.000Z'),
  endsAt: null,
}

describe('events as an owner of managed campaigns', () => {
  const owner = eventsCampaignOwner()

  it('declares the event type behind events:manage on the admin.events tabs', () => {
    expect(owner).toMatchObject({ type: 'event', permission: 'events:manage', tabArea: 'admin.events', contextKey: 'event', topic: { key: 'events.message' } })
    expect(owner.anchors!.map(anchor => anchor.key)).toEqual(['startsAt', 'endsAt'])
    expect(owner.triggers!.map(trigger => trigger.key)).toEqual(['ticket.paid', 'ticket.refunded', 'checked-in'])
    expect(owner.audiences.map(audience => audience.key)).toEqual(['holders', 'checked-in', 'not-checked-in'])
    expect(owner.variables!.map(variable => variable.key)).toEqual(['name', 'startsAt', 'url'])
  })

  it('has audiences that are valid event grants once the id is filled in', () => {
    for (const audience of owner.audiences) {
      for (const grant of campaignOwnerGrants(audience, 'evn_1')) expect(eventGrantSchema.parse(grant)).toMatchObject({ eventId: 'evn_1' })
    }
  })

  it('offers presets that only use what the owner declares', () => {
    expect(owner.presets!.map(preset => preset.key)).toEqual(['reminder', 'thanks', 'confirmation'])
    const variables = campaignOwnerVariableNames(owner)
    for (const preset of owner.presets!) {
      expect(owner.audiences.map(audience => audience.key)).toContain(preset.audience)
      if (preset.trigger.type === 'relative') expect(owner.anchors!.map(anchor => anchor.key)).toContain(preset.trigger.anchor)
      if (preset.trigger.type === 'event') expect(owner.triggers!.map(trigger => trigger.key)).toContain(preset.trigger.key)
      expect(campaignTemplateIssues(preset.content, preset.channels ?? ['email'], variables), preset.key).toEqual([])
    }
    expect(owner.presets!.find(preset => preset.key === 'reminder')!.trigger).toEqual({ type: 'relative', anchor: 'startsAt', offsetMinutes: -1440 })
    expect(owner.presets!.find(preset => preset.key === 'confirmation')!.trigger).toEqual({ type: 'event', key: EVENTS_CAMPAIGN_TRIGGERS.paid })
  })

  it('answers for an event: name, pages, dates and whether it is live', () => {
    const resolved = eventsCampaignOwnerResolved(row, {
      pages: { event: '/events/:slug', adminEvent: '/admin/events/:id' },
      siteUrl: 'https://example.test',
      timeZone: 'Europe/Copenhagen',
      locale: 'da',
    })
    expect(resolved).toMatchObject({
      name: 'Sommerfest',
      url: '/admin/events/evn_1',
      // No end: it ends when it starts.
      anchors: { startsAt: row.startsAt, endsAt: row.startsAt },
      variables: { name: 'Sommerfest', startsAt: row.startsAt, url: 'https://example.test/events/summer%20party' },
      live: true,
      timeZone: 'Europe/Copenhagen',
      record: row,
    })
    const draft = eventsCampaignOwnerResolved({ ...row, status: 'draft', endsAt: new Date('2026-12-25T02:00:00.000Z') })
    expect(draft).toMatchObject({ name: 'Summer party', url: null, live: false, variables: { url: null } })
    expect(draft.anchors!.endsAt).toEqual(new Date('2026-12-25T02:00:00.000Z'))
    expect(draft).not.toHaveProperty('timeZone')
    // A draft holds its relative messages.
    expect(campaignRelativeState({ type: 'relative', anchor: 'startsAt', offsetMinutes: -1440 }, draft.anchors!.startsAt, { now: new Date('2026-12-01T00:00:00.000Z'), live: draft.live })).toMatchObject({ status: 'held' })
  })
})

vi.mock('@nuxthub/db', () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [row] }) }) }) },
  schema: { events: { id: 'id' } },
}))

// The server plugin, with Nitro and campaigns stood in for: which campaigns call each events hook makes.
describe('the campaigns owner plugin', () => {
  type Listener = (ctx: unknown) => unknown
  const listeners = new Map<string, Listener>()
  const changed = vi.fn(async () => 0)
  const removed = vi.fn(async () => 0)
  const trigger = vi.fn(async () => 0)
  const call = (name: string, ctx: unknown) => listeners.get(name)!(ctx)

  beforeEach(async () => {
    vi.resetModules()
    listeners.clear()
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
    vi.stubGlobal('useRuntimeConfig', () => ({ events: {}, public: { events: { pages: { adminEvent: '/admin/events/:id' } } } }))
    // No zone of its own: the app's.
    vi.stubGlobal('useAppConfig', () => ({ frigearUi: { timeZone: 'Europe/Copenhagen' } }))
    vi.stubGlobal('campaignsOwnerChanged', changed)
    vi.stubGlobal('campaignsOwnerRemoved', removed)
    vi.stubGlobal('campaignsTrigger', trigger)
    const plugin = (await import('../../src/runtime/server/plugins/campaigns-owner')).default as unknown as (nitro: unknown) => void
    plugin({ hooks: { hook: (name: string, listener: Listener) => listeners.set(name, listener) } })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('answers campaigns:owner:resolve for events only', async () => {
    const other = { type: 'gathering', id: 'evn_1', owner: null }
    await call('campaigns:owner:resolve', other)
    expect(other.owner).toBeNull()
    const ctx = { type: 'event', id: 'evn_1', owner: null as null | Record<string, unknown> }
    await call('campaigns:owner:resolve', ctx)
    expect(ctx.owner).toMatchObject({ name: 'Summer party', url: '/admin/events/evn_1', live: true, timeZone: 'Europe/Copenhagen' })
  })

  it('retimes on a date change, holds on unpublish and stops on archive and delete', async () => {
    await call('events:updated', { event: { id: 'evn_1' }, changedDates: {} })
    expect(changed).not.toHaveBeenCalled()
    await call('events:updated', { event: { id: 'evn_1' }, changedDates: { startsAt: { from: 'a', to: 'b' } } })
    expect(changed).toHaveBeenLastCalledWith('event', 'evn_1')
    await call('events:status-changed', { event: { id: 'evn_1' }, from: 'published', to: 'draft' })
    expect(changed).toHaveBeenCalledTimes(2)
    await call('events:status-changed', { event: { id: 'evn_1' }, from: 'published', to: 'archived' })
    await call('events:deleted', { event: { id: 'evn_2' } })
    expect(removed.mock.calls).toEqual([['event', 'evn_1'], ['event', 'evn_2']])
  })

  it('sends armed messages to the ticket holder, and never fails the ticket for it', async () => {
    const ticket = { eventId: 'evn_1' }
    await call('events:ticket:paid', { ticket, userId: 7 })
    await call('events:ticket:refunded', { ticket, userId: 8 })
    await call('events:ticket:checked-in', { ticket, userId: 9, checkedInBy: 1 })
    expect(trigger.mock.calls).toEqual([
      ['event', 'evn_1', 'ticket.paid', { userIds: [7] }],
      ['event', 'evn_1', 'ticket.refunded', { userIds: [8] }],
      ['event', 'evn_1', 'checked-in', { userIds: [9] }],
    ])
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    trigger.mockRejectedValueOnce(new Error('database down'))
    await expect(call('events:ticket:paid', { ticket, userId: 7 })).resolves.toBeUndefined()
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })
})
