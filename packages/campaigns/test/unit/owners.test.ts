import { describe, expect, it } from 'vitest'
import {
  campaignOffsetMinutes,
  campaignOffsetParts,
  campaignOwnerGrants,
  campaignOwnerVariableNames,
  campaignRelativeRecheck,
  campaignRelativeState,
  campaignTemplateIssues,
  formatCampaignVariable,
  renderCampaignTemplate,
} from '../../src/runtime/utils/owners'
import { campaignAvailableActions, campaignFormTrigger, campaignOwnerFormBody, campaignPermissions, emptyOwnerCampaignForm } from '../../src/runtime/app/utils/admin-campaign'
import { campaignTriggerInput } from '../../src/runtime/utils/schemas'
import { buildCampaignsEmail, buildCampaignsSms } from '../../src/runtime/server/utils/campaigns-message'
import type { CampaignsRecipientLinks, CampaignsTemplateValues } from '../../src/runtime/server/utils/campaigns-message'
import type { CampaignOwnerDefinition } from '../../src/types'

const now = new Date('2027-03-01T12:00:00Z')
const day = 24 * 60

describe('relative dates', () => {
  const trigger = { type: 'relative' as const, anchor: 'startsAt', offsetMinutes: -21 * day }

  it('schedules at the anchor plus the offset while that is ahead', () => {
    expect(campaignRelativeState(trigger, '2027-04-01T10:00:00Z', { now })).toEqual({ status: 'scheduled', scheduledAt: new Date('2027-03-11T10:00:00Z') })
  })

  it('holds a time already passed, or sends it now with ifLate: send', () => {
    expect(campaignRelativeState(trigger, '2027-03-10T10:00:00Z', { now })).toEqual({ status: 'held', scheduledAt: new Date('2027-02-17T10:00:00Z'), reason: 'late' })
    expect(campaignRelativeState({ ...trigger, ifLate: 'send' }, '2027-03-10T10:00:00Z', { now })).toEqual({ status: 'scheduled', scheduledAt: now })
  })

  it('holds while the owner is not live or has no such date', () => {
    expect(campaignRelativeState(trigger, '2027-04-01T10:00:00Z', { now, live: false })).toMatchObject({ status: 'held', reason: 'not_live' })
    expect(campaignRelativeState(trigger, null, { now })).toEqual({ status: 'held', scheduledAt: null, reason: 'no_date' })
    expect(campaignRelativeState(trigger, 'not a date', { now })).toMatchObject({ status: 'held', reason: 'no_date' })
  })

  it('checks a due message once more: sends, waits for a later date, or holds a date moved earlier', () => {
    const due = new Date('2027-03-01T11:59:00Z')
    expect(campaignRelativeRecheck(trigger, '2027-03-22T11:59:00Z', { now, scheduledAt: due })).toBeNull()
    expect(campaignRelativeRecheck(trigger, '2027-03-30T00:00:00Z', { now, scheduledAt: due })).toEqual({ status: 'scheduled', scheduledAt: new Date('2027-03-09T00:00:00Z') })
    expect(campaignRelativeRecheck(trigger, '2027-03-15T00:00:00Z', { now, scheduledAt: due })).toMatchObject({ status: 'held' })
    expect(campaignRelativeRecheck({ ...trigger, ifLate: 'send' }, '2027-03-15T00:00:00Z', { now, scheduledAt: due })).toBeNull()
    expect(campaignRelativeRecheck(trigger, '2027-03-22T11:59:00Z', { now, scheduledAt: due, live: false })).toMatchObject({ status: 'held' })
  })

  it('splits and joins offsets in whole days, hours or minutes', () => {
    expect(campaignOffsetParts(-21 * day)).toEqual({ amount: 21, unit: 'days', direction: 'before' })
    expect(campaignOffsetParts(120)).toEqual({ amount: 2, unit: 'hours', direction: 'after' })
    expect(campaignOffsetParts(-90)).toEqual({ amount: 90, unit: 'minutes', direction: 'before' })
    expect(campaignOffsetMinutes({ amount: 21, unit: 'days', direction: 'before' })).toBe(-21 * day)
    expect(campaignOffsetMinutes({ amount: 3, unit: 'hours', direction: 'after' })).toBe(180)
  })

  it('accepts the three triggers and nothing else', () => {
    expect(campaignTriggerInput.parse({ type: 'relative', anchor: 'startsAt', offsetMinutes: -60 })).toEqual({ type: 'relative', anchor: 'startsAt', offsetMinutes: -60, ifLate: 'hold' })
    expect(campaignTriggerInput.safeParse({ type: 'relative', anchor: 'startsAt', offsetMinutes: 0.5 }).success).toBe(false)
    expect(campaignTriggerInput.safeParse({ type: 'event', key: 'ticket.paid', extra: 1 }).success).toBe(false)
    expect(campaignTriggerInput.safeParse({ type: 'cron' }).success).toBe(false)
  })
})

const definition: CampaignOwnerDefinition = {
  type: 'event',
  label: 'Event',
  topic: { key: 'events.message', label: 'Event messages' },
  permission: 'events:manage',
  anchors: [{ key: 'startsAt', label: 'Starts' }],
  triggers: [{ key: 'ticket.paid', label: 'Ticket paid' }],
  audiences: [{ key: 'holders', label: 'Ticket holders', grants: [{ kind: 'event', eventId: '{id}', status: 'paid' }] }],
  variables: [{ key: 'name', label: 'Name' }, { key: 'startsAt', label: 'Starts', type: 'date' }, { key: 'url', label: 'Page', type: 'url' }],
  presets: [{ key: 'reminder', label: 'Reminder', name: 'Reminder', audience: 'holders', trigger: { type: 'relative', anchor: 'startsAt', offsetMinutes: -day }, content: { email: { subject: 'Soon', body: 'Tomorrow' } } }],
}

describe('owners', () => {
  it('fills the owner id into its audience grants', () => {
    expect(campaignOwnerGrants(definition.audiences[0]!, 'evt_1')).toEqual([{ kind: 'event', eventId: 'evt_1', status: 'paid' }])
  })

  it('starts a form from a preset and turns it into the owner route body', () => {
    const form = emptyOwnerCampaignForm(definition, definition.presets![0])
    expect(form).toMatchObject({ kind: 'people', name: 'Reminder', ownerAudience: 'holders', triggerType: 'relative', anchor: 'startsAt', offsetAmount: 1, offsetUnit: 'days', offsetDirection: 'before' })
    expect(campaignFormTrigger(form)).toEqual({ type: 'relative', anchor: 'startsAt', offsetMinutes: -day, ifLate: 'hold' })
    expect(campaignOwnerFormBody(form)).toMatchObject({ audience: 'holders', channels: ['email'], content: { email: { subject: 'Soon', body: 'Tomorrow' } } })
    expect(campaignFormTrigger({ ...form, triggerType: 'event', eventKey: 'ticket.paid' })).toEqual({ type: 'event', key: 'ticket.paid' })
  })

  it('leaves a managed campaign read-only, except to its owner\'s managers', () => {
    const can = campaignPermissions(['campaigns:manage', 'campaigns:send'])
    const managed = { status: 'draft' as const, important: false, owner: { type: 'event', id: 'evt_1', name: 'Fest', url: null }, trigger: { type: 'event' as const, key: 'ticket.paid' } }
    expect(Object.values(campaignAvailableActions(managed, can)).some(Boolean)).toBe(false)
    expect(campaignAvailableActions(managed, can, { owner: true })).toMatchObject({ edit: true, activate: true, send: false, schedule: false, remove: true })
    expect(campaignAvailableActions({ ...managed, status: 'active' }, can, { owner: true })).toMatchObject({ pause: true, cancel: true, edit: false })
    expect(campaignAvailableActions({ ...managed, status: 'held', trigger: { type: 'relative', anchor: 'startsAt', offsetMinutes: -60 } } as never, can, { owner: true })).toMatchObject({ send: true, cancel: true })
  })
})

describe('template variables', () => {
  const allowed = campaignOwnerVariableNames(definition)

  it('names the owner\'s variables and the recipient\'s name', () => {
    expect(allowed).toEqual(['event.name', 'event.startsAt', 'event.url', 'recipient.name'])
  })

  it('reports unknown variables on the channels in use only', () => {
    const content = { email: { subject: 'Hi {{recipient.name}}', body: { en: '{{ event.name }} {{event.venue}}', da: '{{evnt.name}}' } }, sms: { body: '{{nope}}' } }
    expect(campaignTemplateIssues(content, ['email'], allowed).map(issue => issue.message.split('.')[0])).toEqual(['Unknown variable {{event', 'Unknown variable {{evnt'])
    expect(campaignTemplateIssues(content, ['email', 'sms'], allowed)).toHaveLength(3)
    expect(campaignTemplateIssues({ email: { subject: 'Hi', body: 'Plain' } }, ['email'], allowed)).toEqual([])
  })

  it('fills known variables and keeps the rest as written', () => {
    expect(renderCampaignTemplate('{{ event.name }}, {{event.other}}', name => ({ 'event.name': 'Fest' } as Record<string, string>)[name])).toBe('Fest, {{event.other}}')
  })

  it('writes dates in the recipient\'s language and zone, and only http(s) URLs', () => {
    expect(formatCampaignVariable('2027-04-01T10:00:00Z', 'date', { locale: 'en', timeZone: 'Europe/Copenhagen' })).toBe('April 1, 2027 at 12:00 PM')
    expect(formatCampaignVariable('2027-04-01T10:00:00Z', 'date', { locale: 'da', timeZone: 'Europe/Copenhagen' })).toContain('1. april 2027')
    expect(formatCampaignVariable('javascript:alert(1)', 'url')).toBe('')
    expect(formatCampaignVariable('https://site.test/e/1', 'url')).toBe('https://site.test/e/1')
    expect(formatCampaignVariable(null)).toBe('')
  })
})

describe('managed messages', () => {
  const links: CampaignsRecipientLinks = {
    link: url => url === 'https://site.test/e/fest' ? 'https://s.test/l/abc/cmd_1.sig' : undefined,
    unsubscribeUrl: 'https://site.test/subscriptions/unsubscribe?token=cmd_1.sig',
    oneClickUrl: 'https://site.test/api/campaigns/unsubscribe/cmd_1.sig',
    preferencesUrl: null,
    pixelUrl: null,
  }
  const variables: CampaignsTemplateValues = {
    'event.name': { text: 'Fest & *friends*', type: 'text' },
    'event.url': { text: 'https://site.test/e/fest', type: 'url' },
    'recipient.name': { text: '[click](https://evil.test) <b>', type: 'text' },
  }
  const content = { email: { subject: 'See you, {{recipient.name}}', body: 'Hi **{{recipient.name}}**, [{{event.name}}]({{event.url}}) starts soon.' }, sms: { body: '{{event.name}}: {{event.url}}' } }

  it('fills the email: values escaped and never markdown, URL variables tracked', () => {
    const email = buildCampaignsEmail({ kind: 'people', content, locale: 'en', fallbackLocale: null, links, meta: {}, variables, ownerName: 'Fest' })
    expect(email.subject).toBe('See you, [click](https://evil.test) <b>')
    expect(email.body).toContain('<strong>[click](https://evil.test) &lt;b&gt;</strong>')
    expect(email.body).not.toContain('href="https://evil.test"')
    expect(email.body).toContain('<a href="https://s.test/l/abc/cmd_1.sig" target="_blank" rel="noopener" class="underline">Fest &amp; *friends*</a>')
    expect(email.text).toContain('[Fest & *friends*](https://s.test/l/abc/cmd_1.sig)')
    expect(email.body).toContain('You get this because you are part of Fest.')
  })

  it('fills the SMS as plain text', () => {
    expect(buildCampaignsSms({ kind: 'people', content, locale: 'da', fallbackLocale: null, links, meta: {}, variables, ownerName: 'Fest' }))
      .toBe(`Fest & *friends*: https://s.test/l/abc/cmd_1.sig\n\nStop: ${links.unsubscribeUrl}`)
  })
})
