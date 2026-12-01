// Events as an owner of managed campaigns (`@frigear-nu/campaigns`): what an event's Messages tab offers. Declared in
// the `campaigns:owners` Nuxt hook (`module.ts`), which only campaigns calls, so nothing here runs without it. The run
// time half (resolving an event, following its changes and happenings) is `server/plugins/campaigns-owner.ts`.
import type { CampaignOwnerDefinition, CampaignOwnerResolved } from '@frigear-nu/campaigns'
import type { EventStatus } from '../types'
import type { Translated } from '@frigear-nu/ui/translated'
import { translate } from '@frigear-nu/ui/translated'
import { fillPath } from './utils/links'
import type { EventPages } from './utils/links'

/** The owner type of an event's messages, as stored on its campaigns and used in `{{event.name}}`. */
export const EVENTS_CAMPAIGN_OWNER = 'event'

/** The happenings of an event that send a message to the ticket holder they happen to. */
export const EVENTS_CAMPAIGN_TRIGGERS = {
  paid: 'ticket.paid',
  refunded: 'ticket.refunded',
  checkedIn: 'checked-in',
} as const

const DAY = 24 * 60

/** The owner definition of events: anchors, happenings, audiences, variables and presets. */
export function eventsCampaignOwner(): CampaignOwnerDefinition {
  const holders = (status?: 'checked-in' | 'not-checked-in') => [{ kind: 'event', eventId: '{id}', ...(status ? { status } : {}) }]
  return {
    type: EVENTS_CAMPAIGN_OWNER,
    label: { en: 'Event', da: 'Arrangement' },
    topic: {
      key: 'events.message',
      label: { en: 'Event messages', da: 'Beskeder om arrangementer' },
      description: {
        en: 'Reminders and news about events you have a ticket to.',
        da: 'Påmindelser og nyt om arrangementer, du har billet til.',
      },
    },
    permission: 'events:manage',
    tabArea: 'admin.events',
    contextKey: 'event',
    tabOrder: 40,
    anchors: [
      { key: 'startsAt', label: { en: 'Starts', da: 'Starter' } },
      // An event without an end ends when it starts.
      { key: 'endsAt', label: { en: 'Ends', da: 'Slutter' } },
    ],
    triggers: [
      { key: EVENTS_CAMPAIGN_TRIGGERS.paid, label: { en: 'Ticket paid', da: 'Billet betalt' }, description: { en: 'A ticket is paid for, or a free ticket is taken.', da: 'En billet bliver betalt, eller en gratis billet bliver taget.' } },
      { key: EVENTS_CAMPAIGN_TRIGGERS.refunded, label: { en: 'Ticket refunded', da: 'Billet refunderet' }, description: { en: 'A paid ticket is refunded in full.', da: 'En betalt billet bliver refunderet helt.' } },
      { key: EVENTS_CAMPAIGN_TRIGGERS.checkedIn, label: { en: 'Checked in', da: 'Tjekket ind' }, description: { en: 'A ticket is scanned at the entrance.', da: 'En billet bliver scannet ved indgangen.' } },
    ],
    audiences: [
      { key: 'holders', label: { en: 'Ticket holders', da: 'Billetholdere' }, description: { en: 'Everyone with a paid ticket.', da: 'Alle med en betalt billet.' }, grants: holders() },
      { key: 'checked-in', label: { en: 'Checked in', da: 'Tjekket ind' }, description: { en: 'Ticket holders who have been checked in.', da: 'Billetholdere, der er tjekket ind.' }, grants: holders('checked-in') },
      { key: 'not-checked-in', label: { en: 'Not checked in', da: 'Ikke tjekket ind' }, description: { en: 'Ticket holders who have not been checked in.', da: 'Billetholdere, der ikke er tjekket ind.' }, grants: holders('not-checked-in') },
    ],
    variables: [
      { key: 'name', label: { en: 'Name', da: 'Navn' } },
      { key: 'startsAt', label: { en: 'Starts', da: 'Starter' }, type: 'date' },
      { key: 'url', label: { en: 'Event page', da: 'Arrangementets side' }, type: 'url' },
    ],
    presets: [
      {
        key: 'reminder',
        label: { en: 'Reminder 1 day before', da: 'Påmindelse 1 dag før' },
        name: 'Reminder 1 day before',
        audience: 'holders',
        trigger: { type: 'relative', anchor: 'startsAt', offsetMinutes: -DAY },
        channels: ['email'],
        content: {
          email: {
            subject: { en: 'Tomorrow: {{event.name}}', da: 'I morgen: {{event.name}}' },
            body: {
              en: 'Hi {{recipient.name}},\n\nSee you at {{event.name}}, {{event.startsAt}}.\n\nRead more: {{event.url}}',
              da: 'Hej {{recipient.name}},\n\nVi ses til {{event.name}}, {{event.startsAt}}.\n\nLæs mere: {{event.url}}',
            },
          },
        },
      },
      {
        key: 'thanks',
        label: { en: 'Thanks after the event', da: 'Tak efter arrangementet' },
        name: 'Thanks after the event',
        audience: 'holders',
        trigger: { type: 'relative', anchor: 'endsAt', offsetMinutes: DAY },
        channels: ['email'],
        content: {
          email: {
            subject: { en: 'Thank you for coming to {{event.name}}', da: 'Tak fordi du kom til {{event.name}}' },
            body: {
              en: 'Hi {{recipient.name}},\n\nThank you for coming to {{event.name}}. We hope to see you again soon.',
              da: 'Hej {{recipient.name}},\n\nTak fordi du kom til {{event.name}}. Vi håber at se dig igen snart.',
            },
          },
        },
      },
      {
        key: 'confirmation',
        label: { en: 'Ticket confirmation', da: 'Billetbekræftelse' },
        name: 'Ticket confirmation',
        audience: 'holders',
        trigger: { type: 'event', key: EVENTS_CAMPAIGN_TRIGGERS.paid },
        channels: ['email'],
        content: {
          email: {
            subject: { en: 'Your ticket to {{event.name}}', da: 'Din billet til {{event.name}}' },
            body: {
              en: 'Hi {{recipient.name}},\n\nYour ticket to {{event.name}}, {{event.startsAt}}, is ready.\n\nSee the event: {{event.url}}',
              da: 'Hej {{recipient.name}},\n\nDin billet til {{event.name}}, {{event.startsAt}}, er klar.\n\nSe arrangementet: {{event.url}}',
            },
          },
        },
      },
    ],
  }
}

/** The fields of an event row the owner answer needs. */
export type EventsCampaignOwnerRow = {
  id: string
  slug: string
  name: Translated
  status: EventStatus | string
  startsAt: Date
  endsAt: Date | null
}

/** Where the answer's links and texts come from: the module's pages, the site's origin, its zone and language. */
export type EventsCampaignOwnerOptions = {
  pages?: EventPages
  /** The public site URL (`runtimeConfig.public.siteUrl`); without it `{{event.url}}` is empty. */
  siteUrl?: string
  timeZone?: string
  /** The language the event's name is given in (the app's default locale). */
  locale?: string
}

function absoluteUrl(siteUrl: string | undefined, path: string): string | null {
  if (!siteUrl) return null
  try {
    const url = new URL(path, siteUrl)
    return /^https?:$/.test(url.protocol) ? url.toString() : null
  }
  catch {
    return null
  }
}

/**
 * The event as campaigns needs it (`campaigns:owner:resolve`): its name, staff page, dates (an event without an end ends
 * when it starts), the values of `{{event.*}}`, and whether it is live (published: a draft holds its relative messages).
 * The record its permission is checked with is the event row itself, so `events:manage` policies see what they always do.
 */
export function eventsCampaignOwnerResolved<R extends EventsCampaignOwnerRow>(row: R, options: EventsCampaignOwnerOptions = {}): CampaignOwnerResolved {
  const name = translate(row.name, options.locale ?? 'en')
  const publicPage = options.pages?.event ? absoluteUrl(options.siteUrl, fillPath(options.pages.event, 'slug', row.slug)) : null
  return {
    name,
    url: options.pages?.adminEvent ? fillPath(options.pages.adminEvent, 'id', row.id) : null,
    anchors: { startsAt: row.startsAt, endsAt: row.endsAt ?? row.startsAt },
    variables: { name, startsAt: row.startsAt, url: publicPage },
    live: row.status === 'published',
    ...(options.timeZone ? { timeZone: options.timeZone } : {}),
    record: row as unknown as Record<string, unknown>,
  }
}
