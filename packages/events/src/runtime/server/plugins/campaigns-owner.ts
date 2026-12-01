import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import type { CampaignOwnerResolveContext } from '@frigear-nu/campaigns'
import { appTimeZoneOf } from '@frigear-nu/ui/utils'
import { EVENTS_CAMPAIGN_OWNER, EVENTS_CAMPAIGN_TRIGGERS, eventsCampaignOwnerResolved } from '../../campaigns-owner'
import type { EventsRuntimeConfig, PublicModuleOptions } from '../../../types'

// Events as an owner of managed campaigns (`@frigear-nu/campaigns`), registered only when campaigns is installed
// (`module.ts`). It answers for an event (its name, dates, page and whether it is live), keeps the event's messages in
// step with it (a moved date retimes them, an unpublished event holds them, a deleted or archived one stops them) and
// sends the messages armed on a ticket's happenings to its holder. A failure here is logged, never thrown: a ticket
// is paid, an event saved and a guest checked in whether or not their messages could follow.
export default defineNitroPlugin((nitro) => {
  const safely = (what: string, eventId: string, run: () => Promise<unknown>) => run().catch((error: unknown) => {
    console.error(`[events] campaigns could not follow ${what} of event ${eventId}`, error)
  })

  nitro.hooks.hook('campaigns:owner:resolve', async (ctx: CampaignOwnerResolveContext) => {
    if (ctx.type !== EVENTS_CAMPAIGN_OWNER) return
    const [row] = await db.select().from(schema.events).where(eq(schema.events.id, ctx.id)).limit(1)
    if (!row) return
    const config = useRuntimeConfig()
    const publicConfig = config.public as { events?: PublicModuleOptions, siteUrl?: unknown, i18n?: { defaultLocale?: unknown } }
    ctx.owner = eventsCampaignOwnerResolved(row, {
      pages: publicConfig.events?.pages,
      siteUrl: typeof publicConfig.siteUrl === 'string' ? publicConfig.siteUrl : undefined,
      // The module's own zone, else the app's (`appConfig.frigearUi.timeZone`), else UTC.
      timeZone: (config.events as EventsRuntimeConfig | undefined)?.timeZone || appTimeZoneOf(useAppConfig()),
      locale: typeof publicConfig.i18n?.defaultLocale === 'string' ? publicConfig.i18n.defaultLocale : undefined,
    })
  })

  nitro.hooks.hook('events:updated', async ({ event, changedDates }) => {
    if (!changedDates.startsAt && !changedDates.endsAt) return
    await safely('a date change', event.id, () => campaignsOwnerChanged(EVENTS_CAMPAIGN_OWNER, event.id))
  })
  nitro.hooks.hook('events:status-changed', async ({ event, to }) => {
    // Archived is gone for good: waiting messages are cancelled, armed ones paused. Back to draft holds the relative
    // ones until it is published again, which times them anew.
    await safely('a status change', event.id, () => to === 'archived'
      ? campaignsOwnerRemoved(EVENTS_CAMPAIGN_OWNER, event.id)
      : campaignsOwnerChanged(EVENTS_CAMPAIGN_OWNER, event.id))
  })
  nitro.hooks.hook('events:deleted', async ({ event }) => {
    await safely('the deletion', event.id, () => campaignsOwnerRemoved(EVENTS_CAMPAIGN_OWNER, event.id))
  })

  const trigger = (key: string) => async ({ ticket, userId }: { ticket: { eventId: string }, userId: number }) => {
    await safely(`"${key}"`, ticket.eventId, () => campaignsTrigger(EVENTS_CAMPAIGN_OWNER, ticket.eventId, key, { userIds: [userId] }))
  }
  nitro.hooks.hook('events:ticket:paid', trigger(EVENTS_CAMPAIGN_TRIGGERS.paid))
  nitro.hooks.hook('events:ticket:refunded', trigger(EVENTS_CAMPAIGN_TRIGGERS.refunded))
  nitro.hooks.hook('events:ticket:checked-in', trigger(EVENTS_CAMPAIGN_TRIGGERS.checkedIn))
})
