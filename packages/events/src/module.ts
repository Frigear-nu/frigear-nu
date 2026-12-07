import {
  addComponentsDir,
  addImports,
  addServerImportsDir,
  addNitroPlugin,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
} from '@nuxt/kit'
import {
  registerDatabaseTable,
  registerModule,
  registerLocales,
  registerTailwindSource,
  resolvePagePath,
  addModulePages,
  addOptionalMenuSource,
  inlineModuleRuntime,
  registerPreloadProvider,
  addModuleRoutes,
  addPageRedirects,
  isPathUnder,
  joinPagePath,
  resolveDashboardHubPath,
  registerActions,
} from '@frigear-nu/module-kit/utils'
import { adminRoute, extendAdminDashboard } from '@frigear-nu/admin/utils'
import { extendGrants, registerAccess } from '@frigear-nu/auth/utils'
import { eventsAccess } from './runtime/access'
import { addMcpDefinitions } from '@frigear-nu/mcp/utils'
import { eventsCampaignOwner } from './runtime/campaigns-owner'
import { eventsHubDashboardItems } from './runtime/dashboard'
import type {
  EventDeletedContext,
  EventStatusChangedContext,
  EventUpdatedContext,
  EventsListFilterContext,
  EventsRuntimeConfig,
  MembershipCheckContext,
  MembershipOptionsContext,
  ModuleOptions,
  PublicModuleOptions,
  PurchaseBeforeContext,
  TicketCheckedInContext,
  TicketHookContext,
} from './types'

export type * from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    events?: ModuleOptions
  }

  interface RuntimeConfig {
    events: EventsRuntimeConfig
  }

  interface PublicRuntimeConfig {
    events: PublicModuleOptions
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /**
     * Membership provider (e.g. `@frigear-nu/subscriptions`): set `ctx.satisfied = true` when the user holds a
     * membership matching `ctx.requirement`. With no provider a requirement can never be met, so it fails closed.
     */
    'events:membership:check': (ctx: MembershipCheckContext) => void | Promise<void>
    /** Membership provider: set `ctx.available = true` and add the selectable memberships to `ctx.options`. */
    'events:membership:options': (ctx: MembershipOptionsContext) => void | Promise<void>
    /**
     * Narrow the staff lists of events: push conditions on `schema.events` to `ctx.where`. Mirror here any policy a
     * host adds on `events:manage`, since lists check without a record and so run no record policy.
     */
    'events:list:filter': (ctx: EventsListFilterContext) => void | Promise<void>
    /** Policy hook: throw to deny a purchase. */
    'events:purchase:before': (ctx: PurchaseBeforeContext) => void | Promise<void>
    /** A ticket became `paid` (free tickets immediately, paid ones after the Stripe event). Send confirmations here. */
    'events:ticket:paid': (ctx: TicketHookContext) => void | Promise<void>
    /** A paid ticket was fully refunded. */
    'events:ticket:refunded': (ctx: TicketHookContext) => void | Promise<void>
    /** A paid ticket was checked in (its first scan; a repeated scan calls nothing). */
    'events:ticket:checked-in': (ctx: TicketCheckedInContext) => void | Promise<void>
    /** An event's own fields were saved (staff route or MCP tool); `changedDates` names the dates that moved. */
    'events:updated': (ctx: EventUpdatedContext) => void | Promise<void>
    /** An event's status changed (published, back to draft, archived). Called after `events:updated`. */
    'events:status-changed': (ctx: EventStatusChangedContext) => void | Promise<void>
    /** An event was deleted (only one without paid tickets can be). */
    'events:deleted': (ctx: EventDeletedContext) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/events'

/** Where the tickets were before the signed-in hub, and still are without it. */
const ACCOUNT_TICKETS_PATH = '/account/tickets'

export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'events' },
  defaults: {
    settings: { pages: {}, reservationMinutes: 30 },
  },
  moduleDependencies: {
    '@nuxthub/core': {
      version: '>=0.10',
      defaults: { kv: true },
    },
    '@frigear-nu/module-kit': { version: '>=0.0.1' },
    '@frigear-nu/auth': { version: '>=0.0.1' },
    '@frigear-nu/mcp': { version: '>=0.0.1' },
    '@frigear-nu/users': { version: '>=0.0.1' },
    '@frigear-nu/ui': { version: '>=0.0.1' },
    '@frigear-nu/stripe': { version: '>=0.0.1' },
    '@frigear-nu/payments': { version: '>=0.0.1' },
    '@frigear-nu/subscriptions': { version: '>=0.0.1', optional: true },
    '@frigear-nu/menu': { version: '>=0.0.1', optional: true },
    '@frigear-nu/widget': { version: '>=0.0.0', optional: true },
    // "My next ticket" on the signed-in hub's dashboard (`runtime/dashboard.ts`).
    '@frigear-nu/dashboard': { version: '>=0.0.0', optional: true },
    // Provides the admin route and shell the admin pages live in; the page components come from `@frigear-nu/ui`.
    '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
  },
  async setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    // Permissions, the `tickets` scope and the opt-in `eventmanager` role (`runtime/access.ts`).
    registerAccess(nuxt, eventsAccess, { roles: !!options.settings?.roles, from: MODULE_NAME })
    const resolver = createResolver(import.meta.url)
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))

    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    const settings = options.settings ?? {}

    const eventsPath = resolvePagePath(settings.pages?.events, '/events')
    const eventPath = resolvePagePath(settings.pages?.event, '/events/:slug')
    // The tickets are an area of the signed-in hub of `@frigear-nu/dashboard` when there is one (`/dashboard/tickets`, in
    // its layout, guard and `dashboard` menu), else a section of the account (`/account/tickets`).
    const hub = resolveDashboardHubPath(nuxt)
    const ticketsPath = resolvePagePath(settings.pages?.tickets, hub ? joinPagePath(hub, 'tickets') : ACCOUNT_TICKETS_PATH)
    const ticketsMenu = ticketsPath && hub && isPathUnder(ticketsPath, hub) ? 'dashboard' : 'account'
    // The admin pages live in the shell of `@frigear-nu/admin`, so they only exist with it.
    const withAdmin = hasNuxtModule('@frigear-nu/admin')
    const adminPath = withAdmin ? resolvePagePath(settings.pages?.admin, adminRoute(nuxt, 'events')) : undefined
    const adminEventPath = withAdmin ? resolvePagePath(settings.pages?.adminEvent, adminRoute(nuxt, 'events', ':id')) : undefined

    nuxt.options.runtimeConfig.events = {
      reservationMinutes: settings.reservationMinutes ?? 30,
      ...(settings.timeZone ? { timeZone: settings.timeZone } : {}),
    }
    nuxt.options.runtimeConfig.public.events = {
      pages: { events: eventsPath, event: eventPath, tickets: ticketsPath, admin: adminPath, adminEvent: adminEventPath },
      ticketsMenu,
    }
    // The tickets moved into the hub by default: the old address redirects there.
    if (settings.pages?.tickets === true && ticketsPath && ticketsPath !== ACCOUNT_TICKETS_PATH) {
      addPageRedirects(nuxt, { [ACCOUNT_TICKETS_PATH]: ticketsPath })
    }

    // --- Database -------------------------------------------------------------------------
    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/server/db/schema.${dialect}`,
    })

    // --- API routes -----------------------------------------------------------------------
    // Static segments (`me`, and `/api/admin/events/{upcoming,membership-options,check-in,ticket-types,...}`) win over
    // `:slug` / `:id` in h3's radix router, whatever the registration order.
    addModuleRoutes(resolver, [
      { method: 'get', path: '', file: 'public/events.get' },
      { method: 'get', path: 'me/tickets', file: 'me/tickets.get' },
      { method: 'get', path: 'me/tickets/:id', file: 'me/ticket.get' },
      { method: 'post', path: 'me/tickets/:id/pay', file: 'me/ticket-pay.post' },
      { method: 'get', path: ':slug', file: 'public/event.get' },
      { method: 'post', path: ':slug/purchase', file: 'public/purchase.post' },
    ], { base: '/api/events' })
    // The account area loads the caller's tickets together with the other modules' data (`useMyTickets()` reads the
    // same key); the handler is shared with `GET /api/events/me/tickets`.
    registerPreloadProvider(nuxt, {
      area: 'account',
      key: 'events:tickets:mine',
      handler: resolver.resolve('./runtime/server/preload/my-tickets'),
    })

    addModuleRoutes(resolver, [
      { method: 'get', path: '', file: 'admin/events.get' },
      { method: 'post', path: '', file: 'admin/events.post' },
      { method: 'get', path: 'membership-options', file: 'admin/membership-options.get' },
      { method: 'get', path: 'upcoming', file: 'admin/upcoming.get' },
      { method: 'post', path: 'check-in', file: 'admin/check-in.post' },
      { method: 'get', path: ':id', file: 'admin/event.get' },
      { method: 'patch', path: ':id', file: 'admin/event.patch' },
      { method: 'delete', path: ':id', file: 'admin/event.delete' },
      { method: 'post', path: ':id/clone', file: 'admin/event-clone.post' },
      { method: 'get', path: ':id/tickets', file: 'admin/attendees.get' },
      { method: 'post', path: ':id/ticket-types', file: 'admin/ticket-types.post' },
      { method: 'patch', path: 'ticket-types/:id', file: 'admin/ticket-type.patch' },
      { method: 'delete', path: 'ticket-types/:id', file: 'admin/ticket-type.delete' },
      { method: 'post', path: 'ticket-types/:id/addon-groups', file: 'admin/addon-groups.post' },
      { method: 'patch', path: 'addon-groups/:id', file: 'admin/addon-group.patch' },
      { method: 'delete', path: 'addon-groups/:id', file: 'admin/addon-group.delete' },
      { method: 'post', path: 'addon-groups/:id/addons', file: 'admin/addons.post' },
      { method: 'patch', path: 'addons/:id', file: 'admin/addon.patch' },
      { method: 'delete', path: 'addons/:id', file: 'admin/addon.delete' },
      { method: 'post', path: 'tickets/:id/cancel', file: 'admin/ticket-cancel.post' },
      { method: 'post', path: 'tickets/:id/refund', file: 'admin/ticket-refund.post' },
    ], { base: '/api/admin/events' })

    addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    inlineModuleRuntime(nuxt, resolver)
    // Ticket cancellations and refunds, recorded with `recordAction` for the audit log (people's tickets and money:
    // never in the activity feed).
    registerActions(nuxt, {
      module: 'events',
      actions: {
        'events.ticket.cancelled': { kind: 'change', feed: true, icon: 'i-lucide-ticket-x' },
        'events.ticket.refunded': { kind: 'change', feed: true, icon: 'i-lucide-undo-2' },
      },
    })
    if (settings.mcp === true) addMcpDefinitions(nuxt, resolver.resolve('./runtime/server/mcp'))
    addNitroPlugin(resolver.resolve('./runtime/server/plugins/payment-hooks'))

    // The `event` grant kind (`@frigear-nu/auth`): the holders of a paid ticket to one event, checked in or not.
    extendGrants(nuxt, {
      kind: 'event',
      label: 'Event',
      labelKey: 'events.grants.event',
      icon: 'i-lucide-ticket',
      server: resolver.resolve('./runtime/server/grants/event'),
      field: resolver.resolve('./runtime/app/grants/EventGrantField.vue'),
      defaults: { eventId: '' },
      order: 40,
    })

    // An event owns managed campaigns (`@frigear-nu/campaigns`): a Messages tab on its staff page, timed from its
    // dates and sent on its tickets' happenings. Only campaigns calls this hook, so it does nothing without it.
    nuxt.hook('campaigns:owners', (owners) => {
      owners.push(eventsCampaignOwner())
    })

    // Subscription plans are the memberships when `@frigear-nu/subscriptions` is installed. Checked once every module
    // has registered, since it may come after this one in `modules`. Other providers hook `events:membership:*` themselves.
    nuxt.hook('modules:done', () => {
      if (hasNuxtModule('@frigear-nu/subscriptions', nuxt)) {
        addNitroPlugin(resolver.resolve('./runtime/server/plugins/subscriptions-membership'))
      }
      // Answers for events and keeps their messages in step, with `@frigear-nu/campaigns` installed.
      if (hasNuxtModule('@frigear-nu/campaigns', nuxt)) {
        addNitroPlugin(resolver.resolve('./runtime/server/plugins/campaigns-owner'))
      }
    })

    // --- App runtime ----------------------------------------------------------------------
    addImports([
      { name: 'useEvents', from: resolver.resolve('./runtime/app/composables/useEvents') },
      { name: 'useEvent', from: resolver.resolve('./runtime/app/composables/useEvents') },
      { name: 'useMyTickets', from: resolver.resolve('./runtime/app/composables/useEvents') },
      { name: 'useEventsLocale', from: resolver.resolve('./runtime/app/composables/useEvents') },
      { name: 'useEventsFallbackLocale', from: resolver.resolve('./runtime/app/composables/useEvents') },
      { name: 'useEventsTranslate', from: resolver.resolve('./runtime/app/composables/useEvents') },
      { name: 'useEventLinks', from: resolver.resolve('./runtime/app/composables/useEventLinks') },
      { name: 'useEventActions', from: resolver.resolve('./runtime/app/composables/useEventActions') },
      { name: 'useEventCatalogActions', from: resolver.resolve('./runtime/app/composables/useEventCatalogActions') },
    ])
    addComponentsDir({ path: resolver.resolve('./runtime/app/components') })

    // Pages are opt-in (they require `@nuxt/ui` in the consuming app).
    addModulePages(MODULE_NAME, resolver, [
      { name: 'events-list', path: eventsPath, file: './runtime/app/pages/events.vue' },
      { name: 'events-detail', path: eventPath, file: './runtime/app/pages/event.vue' },
      { name: 'events-admin', path: adminPath, file: './runtime/app/pages/admin.vue' },
      { name: 'events-admin-event', path: adminEventPath, file: './runtime/app/pages/admin-event.vue' },
      { name: 'events-tickets', path: ticketsPath, file: './runtime/app/pages/tickets.vue' },
    ])

    // Owns the `admin.events` tab area of the admin event page (modules add tabs with
    // `extendTabs(nuxt, 'admin.events', ...)`) when @frigear-nu/widget is installed.
    if (adminEventPath && hasNuxtModule('@frigear-nu/widget')) {
      const { extendTabs } = await import('@frigear-nu/widget/utils')
      extendTabs(nuxt, 'admin.events', [
        { id: 'details', component: resolver.resolve('./runtime/app/tabs/Details.vue'), order: 0, label: 'Details', labelKey: 'events.admin.tabs.details', icon: 'i-lucide-file-text' },
        { id: 'tickets', component: resolver.resolve('./runtime/app/tabs/Tickets.vue'), order: 10, label: 'Tickets', labelKey: 'events.admin.tabs.tickets', icon: 'i-lucide-ticket' },
        { id: 'attendees', component: resolver.resolve('./runtime/app/tabs/Attendees.vue'), order: 20, label: 'Attendees', labelKey: 'events.admin.tabs.attendees', icon: 'i-lucide-users' },
      ])
    }

    // Upcoming events as a stat card and a list on the admin dashboard (`extendAdminDashboard`: the dashboard `admin` with
    // @frigear-nu/dashboard installed, else the `admin.dashboard.*` areas).
    if (adminPath && hasNuxtModule('@frigear-nu/widget')) {
      extendAdminDashboard(nuxt, {
        id: 'events-upcoming-stat',
        component: resolver.resolve('./runtime/app/widgets/UpcomingEventsStat.vue'),
        title: 'Upcoming events',
        titleKey: 'events.admin.dashboard.upcomingStat',
        order: 11,
        size: { cols: 1, maxCols: 2 },
        // Shown to staff who may manage events (the route checks it too).
        permission: eventsAccess.permissions.manage,
      }, 'top')
      extendAdminDashboard(nuxt, {
        id: 'events-upcoming',
        component: resolver.resolve('./runtime/app/widgets/UpcomingEvents.vue'),
        title: 'Next events',
        icon: 'i-lucide-calendar-days',
        titleKey: 'events.admin.dashboard.upcoming',
        order: 30,
        size: { cols: 2, minCols: 1 },
        permission: eventsAccess.permissions.manage,
      }, 'side')
    }

    // "My next ticket" on the signed-in hub's dashboard, when there is a hub (`extendHubDashboard`).
    if (hasNuxtModule('@frigear-nu/dashboard')) {
      const { extendHubDashboard } = await import('@frigear-nu/dashboard/utils')
      extendHubDashboard(nuxt, eventsHubDashboardItems(path => resolver.resolve(path)))
    }

    addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus'), menu: 'account' })
  },
})
