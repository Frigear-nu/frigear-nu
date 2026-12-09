import {
  addImports,
  addServerImportsDir,
  addNitroPlugin,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
} from '@nuxt/kit'
import {
  addModuleRoutes,
  extendDatabaseTable,
  registerDatabaseTable,
  registerLocales,
  registerModule,
  registerTailwindSource,
  inlineModuleRuntime,
} from '@frigear-nu/module-kit/utils'
import { registerAccess } from '@frigear-nu/auth/utils'
import { paymentsAccess } from './runtime/access'
import { extendUsersAdmin } from '@frigear-nu/users/utils'
import { addMcpDefinitions } from '@frigear-nu/mcp/utils'
import { getStripeAccountsModeOf, registerStripeEventHandler } from '@frigear-nu/stripe/utils'
import type {
  CheckoutBeforeContext,
  ModuleOptions,
  PaymentHookContext,
  PaymentsRuntimeConfig,
} from './types'

export type {
  CheckoutBeforeContext,
  CreatePaymentInput,
  CreatePaymentResult,
  InvoicePaymentInput,
  ModuleOptions,
  PaymentDto,
  PaymentHookContext,
  PaymentItem,
  PaymentReference,
  PaymentStatus,
  PaymentsRuntimeConfig,
  ResumeResponse,
} from './types'

declare module '@nuxt/schema' {
  interface NuxtConfig {
    payments?: ModuleOptions
  }

  interface RuntimeConfig {
    payments: PaymentsRuntimeConfig
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    /** Policy hook: throw to deny a checkout, or adjust `ctx.params` before it reaches Stripe. */
    'payments:checkout:before': (ctx: CheckoutBeforeContext) => void | Promise<void>
    /** A payment became `paid` (fired once, from the verified Stripe event). */
    'payments:paid': (ctx: PaymentHookContext) => void | Promise<void>
    /** An asynchronous payment method failed. */
    'payments:failed': (ctx: PaymentHookContext) => void | Promise<void>
    /** The Checkout session expired without payment. */
    'payments:expired': (ctx: PaymentHookContext) => void | Promise<void>
    /** The payment was (partially) refunded; inspect `payment.status` / `payment.refundedAmount`. */
    'payments:refunded': (ctx: PaymentHookContext) => void | Promise<void>
  }
}

const MODULE_NAME = '@frigear-nu/payments'

export default defineNuxtModule<ModuleOptions>({
  meta: { name: MODULE_NAME, configKey: 'payments' },
  defaults: {
    settings: { checkoutExpiresInMinutes: 30, mcp: false },
  },
  moduleDependencies: {
    '@nuxthub/core': {
      version: '>=0.10',
      defaults: { kv: true },
    },
    '@frigear-nu/module-kit': { version: '>=0.0.1' },
    '@frigear-nu/auth': { version: '>=0.0.1' },
    '@frigear-nu/users': { version: '>=0.0.1' },
    '@frigear-nu/stripe': { version: '>=0.0.1' },
    '@frigear-nu/mcp': { version: '>=0.0.1' },
    // `usePayments` loads through `useCachedFetch`; the widgets and the admin tab use its components and helpers.
    '@frigear-nu/ui': { version: '>=0.0.1' },
    '@frigear-nu/widget': { version: '>=0.0.0', optional: true },
    // The admin user tab and card are built from its components, so they are only added with it.
    '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
  },
  async setup(options, nuxt) {
    registerModule(MODULE_NAME, nuxt)
    // Permissions and the `payments` scope (`runtime/access.ts`).
    registerAccess(nuxt, paymentsAccess)
    const resolver = createResolver(import.meta.url)
    registerTailwindSource(nuxt, resolver.resolve('./runtime/app'))
    registerLocales(nuxt, resolver.resolve('./runtime/i18n/lang'))

    nuxt.options.runtimeConfig.payments = {
      checkoutExpiresInMinutes: options.settings?.checkoutExpiresInMinutes ?? 30,
    }

    // --- Database -------------------------------------------------------------------------
    registerDatabaseTable(nuxt, {
      resolver,
      schema: dialect => `./runtime/server/db/schema.${dialect}`,
    })
    // Dynamic Stripe accounts (`stripe.settings.accounts`): each payment remembers its account. Static apps get no
    // column, so they need no migration.
    if (getStripeAccountsModeOf(nuxt) === 'dynamic') {
      extendDatabaseTable(nuxt, {
        resolver,
        name: 'payments',
        file: dialect => `./runtime/server/db/accounts.${dialect}`,
      })
    }

    // --- Stripe events --------------------------------------------------------------------
    // No webhook route of our own: @frigear-nu/stripe verifies, dedupes and dispatches events.
    registerStripeEventHandler(nuxt, {
      events: [
        'checkout.session.completed',
        'checkout.session.async_payment_succeeded',
        'checkout.session.async_payment_failed',
        'checkout.session.expired',
        'charge.refunded',
      ],
      handler: resolver.resolve('./runtime/server/stripe/payment-events'),
    })

    // --- API routes -----------------------------------------------------------------------
    addModuleRoutes(resolver, [
      { method: 'get', path: 'me', file: 'me/payments.get' },
      { method: 'post', path: 'me/:id/resume', file: 'me/resume.post' },
    ], { base: '/api/payments' })

    // Staff view of a user's payments plus a "Payments" tab and a "Last payment" card on the admin user page of
    // `@frigear-nu/users`, authorized with `payments:manage`.
    await extendUsersAdmin(nuxt, {
      routes: [{ method: 'get', path: 'payments', handler: resolver.resolve('./runtime/server/routes/admin/user-payments.get') }],
      tab: {
        id: 'payments',
        component: resolver.resolve('./runtime/app/tabs/Payments.vue'),
        order: 20,
        label: 'Payments',
        labelKey: 'payments.admin.tab',
        icon: 'i-lucide-credit-card',
        permission: 'payments:manage',
      },
      widget: {
        id: 'payments-last',
        component: resolver.resolve('./runtime/app/widgets/AdminLastPayment.vue'),
        order: 20,
        size: { cols: 2, minCols: 1 },
        permission: 'payments:manage',
      },
    })

    // Recent transactions and revenue on the admin dashboard (`extendAdminDashboard`: the dashboard `admin` with
    // @frigear-nu/dashboard installed, else the `admin.dashboard.*` areas).
    addModuleRoutes(resolver, [
      { method: 'get', path: 'recent', file: 'admin/recent.get' },
    ], { base: '/api/admin/payments' })
    if (hasNuxtModule('@frigear-nu/admin') && hasNuxtModule('@frigear-nu/widget')) {
      const { extendAdminDashboard } = await import('@frigear-nu/admin/utils')
      extendAdminDashboard(nuxt, {
        id: 'payments-revenue-stat',
        component: resolver.resolve('./runtime/app/widgets/RevenueStat.vue'),
        title: 'Revenue, 30 days',
        titleKey: 'payments.admin.dashboard.revenueStat',
        order: 12,
        size: { cols: 1, maxCols: 2 },
        // Shown to staff who may see payments (the route checks it too).
        permission: paymentsAccess.permissions.manage,
      }, 'top')
      extendAdminDashboard(nuxt, {
        id: 'payments-recent',
        component: resolver.resolve('./runtime/app/widgets/RecentTransactions.vue'),
        title: 'Recent transactions',
        icon: 'i-lucide-receipt',
        titleKey: 'payments.admin.dashboard.recent',
        order: 40,
        size: { cols: 2, minCols: 1 },
        permission: paymentsAccess.permissions.manage,
        props: {
          tabId: 'payments',
        },
      }, 'side')
    }

    addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    inlineModuleRuntime(nuxt, resolver)
    // Stores membership (invoice) payments announced by `@frigear-nu/subscriptions` when that module is installed.
    addNitroPlugin(resolver.resolve('./runtime/server/plugins/invoice-payments'))
    if (options.settings?.mcp === true) addMcpDefinitions(nuxt, resolver.resolve('./runtime/server/mcp'))

    addImports([
      { name: 'usePayments', from: resolver.resolve('./runtime/app/composables/usePayments') },
    ])
  },
})
