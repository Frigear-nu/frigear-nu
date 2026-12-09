import type Stripe from 'stripe'
import type { H3Event } from 'h3'

export type ModuleOptions = {
  settings?: {
    /** Path the Stripe webhook is served on. Defaults to `/api/stripe/webhook`. */
    webhookPath?: string
    /**
     * Where the Stripe keys come from. `static` (the default): one account, from runtime config (`NUXT_STRIPE_*`).
     * `dynamic`: an account per request (a tenant, an organisation...), resolved by a `StripeAccountResolver` the
     * host registers. Dynamic mode adds the `stripe_customers` table and a `${webhookPath}/:account` webhook route.
     */
    accounts?: StripeAccountsMode
  }
}

/** See `ModuleOptions['settings']['accounts']`. */
export type StripeAccountsMode = 'static' | 'dynamic'

/** One Stripe account and its keys. In static mode it is `{ id: 'default', ... }` from runtime config. */
export type StripeAccount = {
  /** Stable id of the account in your app (a tenant id, a slug...). Stored with customers and payments. */
  id: string
  /** Secret (`sk_...`) or restricted (`rk_...`) API key. */
  secretKey: string
  /** Signing secret of this account's webhook endpoint (`whsec_...`). Required to receive its events. */
  webhookSecret?: string
  /** Publishable key (`pk_...`), served to the browser through `getStripePublishableKey`. */
  publishableKey?: string
  /** Whether the keys are live keys. Informational only. */
  livemode?: boolean
}

/** What a resolver gets: the request (when there is one) and/or an account id stored earlier. */
export type StripeAccountResolveInput = {
  /** The request to resolve the account for (its host, session, route param...). */
  event?: H3Event
  /** An account id stored earlier (e.g. `payments.account_id`) or taken from the webhook URL. Wins over `event`. */
  accountId?: string
}

/** Resolves Stripe accounts in `dynamic` mode. Register one with `registerStripeAccountResolver` or `defineStripeAccountResolver`. */
export type StripeAccountResolver = {
  /** The account for a request or id, or `null` when there is none (the caller answers 404). */
  resolve: (input: StripeAccountResolveInput) => StripeAccount | null | Promise<StripeAccount | null>
  /** Every account id, for background work that is not tied to a request (scheduled tasks). Optional. */
  list?: () => string[] | Promise<string[]>
}

/** `useStripeAccount()`: the resolved account and its Stripe client. */
export type StripeAccountClient = {
  account: StripeAccount
  stripe: Stripe
}

/** Where a helper takes its account from: an account (or its id), or the request to resolve it for. */
export type StripeAccountOptions = {
  account?: string | StripeAccount
  event?: H3Event
}

/** Private runtime config (`useRuntimeConfig().stripe`), set through `NUXT_STRIPE_*` env vars. */
export type StripeRuntimeConfig = {
  secretKey: string
  webhookSecret: string
  apiVersion: string
}

/** Public runtime config (`useRuntimeConfig().public.stripe`). */
export type StripePublicRuntimeConfig = {
  publishableKey: string
}

/** Every Stripe event type string, e.g. `'customer.subscription.updated'`. */
export type StripeEventType = Stripe.Event['type']

/** The `Stripe.Event` for a given event type (or union of event types). */
export type StripeEventOf<T extends StripeEventType = StripeEventType> = Extract<Stripe.Event, { type: T }>

export type StripeEventHandlerContext = {
  /** A ready-to-use Stripe SDK instance for the account that sent the event (see `useStripeAccount`). */
  stripe: Stripe
  /** The account that sent the event: `{ id: 'default' }` in static mode. */
  account: { id: string }
  /** The local user owning the event's Stripe customer (in this account), or `null` if there is none / it is unknown. */
  userId: number | null
  /** The Nitro request event of the webhook call. */
  event: H3Event
}

export type StripeEventHandler<T extends StripeEventType = StripeEventType> = (
  event: StripeEventOf<T>,
  ctx: StripeEventHandlerContext,
) => void | Promise<void>

/** A handler registered at build time through `registerStripeEventHandler`. */
export type RegisteredStripeEventHandler = {
  /** Event types to subscribe to, or `'*'` for every event. */
  events: string[] | '*'
  /** Absolute path to a file whose default export is a `defineStripeEventHandler(...)` result. */
  handler: string
  /** Lower runs first. Defaults to `100`. */
  order?: number
}

/** A resolver registered at build time through `registerStripeAccountResolver`. */
export type RegisteredStripeAccountResolver = {
  /** Absolute path to a file whose default export is a `StripeAccountResolver` (see `defineStripeAccountResolver`). */
  file: string
}
