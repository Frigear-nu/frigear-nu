import {
  addComponentsDir,
  addImports,
  addNitroPlugin,
  addRouteMiddleware,
  addServerImports,
  addServerImportsDir,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
} from '@nuxt/kit'
import {
  addModuleRoutes,
  extendDatabaseTable,
  registerDatabaseTable,
  registerModule,
  registerLocales,
  registerTailwindSource,
  resolvePagePath,
  addModulePages,
  addOptionalMenuSource,
  inlineModuleRuntime,
  registerPreloadProvider,
} from '@frigear-nu/module-kit/utils'
import { addRoleRequirement, extendGrants, registerAccess } from '@frigear-nu/auth/utils'
import { subscriptionsAccess } from './runtime/access'
import { extendUsersAdmin } from '@frigear-nu/users/utils'
import { addMcpDefinitions } from '@frigear-nu/mcp/utils'
import { getStripeAccountsModeOf, registerStripeEventHandler } from '@frigear-nu/stripe/utils'
import type {
  CheckoutBeforeContext,
  InvoicePaymentEvent,
  ModuleOptions,
  PlansFilterContext,
  PublicModuleOptions,
  SubscriptionsRuntimeConfig,
} from './types'

export type {
  AdminMembershipResponse,
  AdminPaymentLinkResponse,
  CheckoutBeforeContext,
  CheckoutBody,
  CheckoutResponse,
  InvoicePaymentEvent,
  MeResponse,
  ModuleOptions,
  PaymentFailureAlertsConfig,
  PlanAvailability,
  PlanConfig,
  PlanDisabledRange,
  PlanGrant,
  PlanPrice,
  PlanPriceRef,
  PlansFilterContext,
  PlansResponse,
  PortalBody,
  PublicModuleOptions,
  PublicPlan,
  RenewalReminderConfig,
  ResolvedPlan,
  SubscriptionDto,
  SubscriptionsRuntimeConfig,
} from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    subscriptions?: ModuleOptions
  }

  interface RuntimeConfig {
    subscriptions: SubscriptionsRuntimeConfig
  }

  interface PublicRuntimeConfig {
    subscriptions: PublicModuleOptions
  }
}

declare module '#app' {
  interface PageMeta {
    subscription?: { plans?: string[], redirectTo?: string }
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /** Policy hook: throw to deny a checkout / plan change, or adjust `ctx.params`. */
    'subscriptions:checkout:before': (ctx: CheckoutBeforeContext) => void | Promise<void>
    /** Policy hook: hide or reorder plans by changing `ctx.plans` in place. */
    'subscriptions:plans:filter': (ctx: PlansFilterContext) => void | Promise<void>
    /** A membership invoice was paid, failed or voided. Only fired when `@frigear-nu/payments` is installed, which stores it. */
    'subscriptions:invoice': (ctx: { invoice: InvoicePaymentEvent }) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/subscriptions'

export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'subscriptions' },
  defaults: {
    plans: {},
    settings: { pages: {}, allowChangeInPortal: false },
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
    // The payment link email is dispatched through it.
    '@frigear-nu/notify': { version: '>=0.0.1' },
    '@frigear-nu/stripe': { version: '>=0.0.1' },
    // The pages and admin pieces are built from its components and composables (`SectionCard`, `useFormat`, ...).
    '@frigear-nu/ui': { version: '>=0.0.1' },
    '@frigear-nu/menu': { version: '>=0.0.1', optional: true },
    // Membership invoices are only announced (and stored as payments) when it is installed.
    '@frigear-nu/payments': { version: '>=0.0.0', optional: true },
    '@frigear-nu/widget': { version: '>=0.0.0', optional: true },
    // The admin user tab and card live on its admin user page, so they are only added with it.
    '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
    // The members export is recorded in its log when it is installed.
    '@frigear-nu/audit-log': { version: '>=0.0.0', optional: true },
  },
  async setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    const resolver = createResolver(import.meta.url)
    registerAccess(nuxt, subscriptionsAccess)
    // Roles can require a membership: `requirements: { subscription: '*' }` (any plan) or a plan key / plan keys.
    addRoleRequirement(nuxt, { name: 'subscription', path: resolver.resolve('./runtime/server/requirements/subscription') })
    // The `plan` grant kind of auth's grant lists: records (help center articles, mailboxes, documents...) limited to
    // people with a membership, on any plan (`'*'`) or on named plans.
    extendGrants(nuxt, {
      kind: 'plan',
      label: 'Membership plan',
      labelKey: 'subscriptions.grants.plan',
      icon: 'i-lucide-badge-check',
      server: resolver.resolve('./runtime/server/grants/plan'),
      field: resolver.resolve('./runtime/app/grants/PlanGrantField.vue'),
      defaults: { plans: '*' },
      order: 40,
    })
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))

    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))
    const settings = options.settings ?? {}
    const plans = options.plans ?? {}

    if (!nuxt.options.hub?.kv) {
      throw new Error('[@frigear-nu/subscriptions] NuxtHub KV is required (plans cache). Set `hub: { kv: true }` in your Nuxt config.')
    }

    const membershipPath = resolvePagePath(settings.pages?.membership, '/account/membership')
    const successPath = resolvePagePath(settings.pages?.success, '/account/membership/success')
    const cancelPath = resolvePagePath(settings.pages?.cancel, '/account/membership/cancel')

    const planEntries = Object.entries(plans)
    nuxt.options.runtimeConfig.subscriptions = {
      welcomeEmail: options.welcomeEmail !== false,
      membershipStatusEmails: options.membershipStatusEmails === true,
      cardExpiryEmail: options.cardExpiryEmail === true,
      renewalReminder: {
        days: options.renewalReminder?.days ?? 14,
        origin: options.renewalReminder?.origin ?? '',
        portalLoginUrl: options.renewalReminder?.portalLoginUrl ?? '',
      },
      paymentFailureAlerts: {
        email: options.paymentFailureAlerts?.email ?? '',
        slackWebhookUrl: options.paymentFailureAlerts?.slackWebhookUrl ?? '',
        adminOrigin: options.paymentFailureAlerts?.adminOrigin ?? '',
      },
      plans: Object.fromEntries(planEntries.map(([key, plan]) => [key, {
        prices: plan.prices,
        label: plan.label,
        description: plan.description,
        rank: plan.rank,
        features: plan.features,
        availability: plan.availability,
      }])),
    }
    nuxt.options.runtimeConfig.public.subscriptions = {
      pages: { membership: membershipPath, success: successPath, cancel: cancelPath },
      plans: planEntries
        .map(([key, plan]) => ({ key, label: plan.label ?? key, description: plan.description, rank: plan.rank, features: plan.features }))
        .sort((a, b) => a.rank - b.rank),
      allowChangeInPortal: settings.allowChangeInPortal === true,
    }

    // --- Database -------------------------------------------------------------------------
    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/server/db/schema.${dialect}`,
    })
    // Dynamic Stripe accounts (`stripe.settings.accounts`): each subscription remembers its account. Static apps get
    // no column, so they need no migration.
    if (getStripeAccountsModeOf(nuxt) === 'dynamic') {
      extendDatabaseTable(nuxt, {
        resolver,
        name: 'subscriptions',
        file: dialect => `./runtime/server/db/accounts.${dialect}`,
      })
    }

    // --- Stripe webhook handlers ----------------------------------------------------------
    registerStripeEventHandler(nuxt, {
      events: [
        'customer.subscription.created',
        'customer.subscription.updated',
        'customer.subscription.deleted',
        'customer.subscription.paused',
        'customer.subscription.resumed',
      ],
      handler: resolver.resolve('./runtime/server/stripe/subscription-events'),
    })

    registerStripeEventHandler(nuxt, {
      events: ['invoice.payment_failed'],
      handler: resolver.resolve('./runtime/server/stripe/payment-failure-alert'),
    })

    registerStripeEventHandler(nuxt, {
      events: ['invoice.payment_failed', 'customer.subscription.deleted'],
      handler: resolver.resolve('./runtime/server/stripe/membership-status'),
      order: 200,
    })

    registerStripeEventHandler(nuxt, {
      events: ['checkout.session.completed', 'checkout.session.async_payment_succeeded'],
      handler: resolver.resolve('./runtime/server/stripe/checkout-membership'),
      order: 200,
    })

    // Membership charges show up as payments only when `@frigear-nu/payments` is installed; otherwise nothing changes.
    if (hasNuxtModule('@frigear-nu/payments', nuxt)) {
      registerStripeEventHandler(nuxt, {
        events: ['invoice.paid', 'invoice.payment_failed', 'invoice.voided', 'invoice.marked_uncollectible'],
        handler: resolver.resolve('./runtime/server/stripe/invoice-events'),
      })
    }

    const reminderCron = '0 8 * * *'
    nuxt.hook('nitro:config', (nitro) => {
      nitro.experimental ||= {}
      nitro.experimental.tasks = true
      nitro.tasks ||= {}
      nitro.tasks['subscriptions:renewal-reminders'] = {
        handler: resolver.resolve('./runtime/server/tasks/renewal-reminders'),
        description: 'Remind members before their membership renews or expires.',
      }
      nitro.tasks['subscriptions:manual-membership-ended'] = {
        handler: resolver.resolve('./runtime/server/tasks/manual-membership-ended'),
        description: 'Notify members whose free membership expired or was revoked.',
      }
      nitro.tasks['subscriptions:card-expiry'] = {
        handler: resolver.resolve('./runtime/server/tasks/card-expiry'),
        description: 'Remind members before the card used for renewal expires.',
      }
      const schedules = (nitro.scheduledTasks ||= {})
      const existing = schedules[reminderCron]
      schedules[reminderCron] = [
        ...(Array.isArray(existing) ? existing : existing ? [existing] : []),
        'subscriptions:renewal-reminders',
        'subscriptions:manual-membership-ended',
        'subscriptions:card-expiry',
      ]
    })
    nuxt.hook('nitro:init', (nitro) => {
      if (!nitro.options.preset.startsWith('cloudflare')) return
      const wrangler = ((nitro.options.cloudflare ||= {}).wrangler ||= {})
      wrangler.triggers = { ...wrangler.triggers, crons: [...new Set([...(wrangler.triggers?.crons ?? []), reminderCron])] }
    })

    // --- API routes -----------------------------------------------------------------------
    // `plans` and `me` are static segments next to the caller's own `me/...` actions.
    addModuleRoutes(resolver, [
      { method: 'get', path: 'plans', file: 'subscriptions/plans.get' },
      { method: 'get', path: 'me', file: 'subscriptions/me.get' },
      { method: 'post', path: 'me/checkout', file: 'me/checkout.post' },
      { method: 'post', path: 'me/portal', file: 'me/portal.post' },
    ], { base: '/api/subscriptions' })
    addModuleRoutes(resolver, [
      { method: 'get', path: 'members/export', file: 'admin/members-export.get' },
    ], { base: '/api/admin/subscriptions' })
    // The account area loads it together with the other modules' data (`useSubscription()` reads the same key).
    registerPreloadProvider(nuxt, {
      area: 'account',
      key: 'subscriptions:me',
      handler: resolver.resolve('./runtime/server/preload/my-subscriptions'),
    })
    // Staff membership management (grant free / payment link / revoke) plus a "Membership" tab and a summary card on
    // the admin user page of `@frigear-nu/users`, authorized with `loadUsersAdminTarget`: `users:read` for reads,
    // `subscriptions:manage` (with target protection) for changes. Used by the `UsersAdminMembership` component.
    await extendUsersAdmin(nuxt, {
      routes: ([
        ['get', 'membership', 'membership.get'],
        ['get', 'membership/history', 'membership-history.get'],
        ['post', 'membership', 'membership.post'],
        ['delete', 'membership', 'membership.delete'],
        ['post', 'membership/payment-link', 'payment-link.post'],
      ] as const).map(([method, path, file]) => ({ method, path, handler: resolver.resolve(`./runtime/server/routes/admin/${file}`) })),
      tab: {
        id: 'membership',
        component: resolver.resolve('./runtime/app/tabs/Membership.vue'),
        order: 10,
        label: 'Membership',
        labelKey: 'subscriptions.admin.tab',
        icon: 'i-lucide-badge-check',
      },
      widget: {
        id: 'subscriptions-current',
        component: resolver.resolve('./runtime/app/widgets/AdminCurrentSubscription.vue'),
        order: 10,
        size: { cols: 2, minCols: 1 },
      },
    })
    addNitroPlugin(resolver.resolve('./runtime/server/plugins/users-membership-filter'))

    // The emails this module sends, as templates @frigear-nu/email-templates renders when installed.
    nuxt.hook('notify:email:templates', sources => sources.push({ dir: resolver.resolve('./runtime/emails') }))
    addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    // The members export records itself in `@frigear-nu/audit-log` when it is installed, and nowhere otherwise.
    addServerImports([{
      name: 'subscriptionsRecordExport',
      from: resolver.resolve(hasNuxtModule('@frigear-nu/audit-log', nuxt) ? './runtime/server/audit/record' : './runtime/server/audit/none'),
    }])
    inlineModuleRuntime(nuxt, resolver)
    if (settings.mcp === true) addMcpDefinitions(nuxt, resolver.resolve('./runtime/server/mcp'))

    // --- App runtime (owned by the UI side of the package) ---------------------------------
    addImports([
      { name: 'usePlans', from: resolver.resolve('./runtime/app/composables/usePlans') },
      { name: 'useSubscription', from: resolver.resolve('./runtime/app/composables/useSubscription') },
    ])
    addComponentsDir({ path: resolver.resolve('./runtime/app/components') })
    addRouteMiddleware({
      name: 'subscription',
      path: resolver.resolve('./runtime/app/middleware/subscription'),
    })

    // Pages are opt-in (they require `@nuxt/ui` in the consuming app).
    addModulePages(MODULE_NAME, resolver, [
      { name: 'subscriptions-membership', path: membershipPath, file: './runtime/app/pages/membership.vue' },
      { name: 'subscriptions-success', path: successPath, file: './runtime/app/pages/success.vue' },
      { name: 'subscriptions-cancel', path: cancelPath, file: './runtime/app/pages/cancel.vue' },
    ])

    addOptionalMenuSource(nuxt, { file: resolver.resolve('./runtime/menus'), menu: 'account' })

    // A summary of the membership on the account overview (`account.overview` area of `@frigear-nu/account`).
    if (membershipPath && hasNuxtModule('@frigear-nu/widget', nuxt)) {
      const { extendWidgets } = await import('@frigear-nu/widget/utils')
      extendWidgets(nuxt, 'account.overview', { id: 'subscriptions-membership', component: resolver.resolve('./runtime/app/widgets/MembershipSummary.vue'), order: 10 })
    }
  },
})
