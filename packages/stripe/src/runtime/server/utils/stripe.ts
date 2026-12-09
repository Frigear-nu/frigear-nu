import Stripe from 'stripe'
import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, eq, isNull } from 'drizzle-orm'
import { notConfigured, notFound } from '@frigear-nu/module-kit/server'
import { mode as accountsMode, resolver as registeredResolver } from '#stripe/accounts'
import { getRuntimeStripeAccountResolver } from '../../utils/accounts'
import type { stripeCustomers } from '../db/customers.sqlite'
import type {
  StripeAccount,
  StripeAccountClient,
  StripeAccountOptions,
  StripeAccountResolveInput,
  StripeAccountsMode,
} from '../../../types'

/** The account id of static mode (keys from runtime config). Mirrors `STRIPE_DEFAULT_ACCOUNT_ID` of the module. */
const DEFAULT_ACCOUNT_ID = 'default'

/** At most this many SDK clients are kept (one per account and API version); the least recently used goes first. */
const MAX_CLIENTS = 100

const clients = new Map<string, { key: string, client: Stripe }>()

/** One SDK client per (account, API version), recreated when the account's key changes. Bounded, LRU. */
function clientFor(account: StripeAccount, apiVersion: string): Stripe {
  const cacheKey = `${account.id}\u0000${apiVersion}`
  const hit = clients.get(cacheKey)
  clients.delete(cacheKey)
  if (hit && hit.key === account.secretKey) {
    clients.set(cacheKey, hit)
    return hit.client
  }

  const client = new Stripe(account.secretKey, {
    apiVersion: apiVersion as Stripe.StripeConfig['apiVersion'],
    httpClient: Stripe.createFetchHttpClient(),
  })
  clients.set(cacheKey, { key: account.secretKey, client })
  while (clients.size > MAX_CLIENTS) {
    const oldest = clients.keys().next().value
    if (oldest === undefined) break
    clients.delete(oldest)
  }
  return client
}

/** `static` (one account from runtime config, the default) or `dynamic` (accounts from a resolver). */
export function getStripeAccountsMode(): StripeAccountsMode {
  return accountsMode
}

function staticStripeAccount(): StripeAccount {
  const config = useRuntimeConfig()
  const { secretKey, webhookSecret } = config.stripe
  if (!secretKey) {
    throw notConfigured('Stripe is not configured (missing `runtimeConfig.stripe.secretKey` / NUXT_STRIPE_SECRET_KEY).')
  }
  return {
    id: DEFAULT_ACCOUNT_ID,
    secretKey,
    webhookSecret: webhookSecret || undefined,
    publishableKey: config.public.stripe?.publishableKey || undefined,
    livemode: /^(?:sk|rk)_live_/.test(secretKey),
  }
}

function accountResolver() {
  const resolver = getRuntimeStripeAccountResolver() ?? registeredResolver
  if (!resolver) {
    throw notConfigured('Stripe accounts are `dynamic`, but no account resolver is registered (`registerStripeAccountResolver` at build time or `defineStripeAccountResolver` from a Nitro plugin).')
  }
  return resolver
}

type AccountSlot = { stripeAccount?: Promise<StripeAccount | null> }

/**
 * The resolver's answer for a request or account id, or `null`. A request's account is resolved once per request
 * (kept on `event.context`), and the webhook stores the account of the event there, so `useStripeAccount(ctx.event)`
 * in a handler gets the account that sent the event.
 */
async function resolveDynamicAccount(input: StripeAccountResolveInput): Promise<StripeAccount | null> {
  const resolver = accountResolver()
  if (input.accountId !== undefined || !input.event) {
    return (await resolver.resolve(input)) ?? null
  }
  const slot = input.event.context as AccountSlot
  slot.stripeAccount ??= Promise.resolve(resolver.resolve({ event: input.event })).then(account => account ?? null)
  return slot.stripeAccount
}

/** Pins the account of a request, so later lookups for it skip the resolver. Internal: used by the webhook. */
export function setStripeRequestAccount(event: H3Event, account: StripeAccount): void {
  (event.context as AccountSlot).stripeAccount = Promise.resolve(account)
}

/** A request, an account id, an account, or the resolver input itself. */
export type StripeAccountInput = H3Event | string | StripeAccount | StripeAccountResolveInput | undefined

function toResolveInput(input: StripeAccountInput): StripeAccountResolveInput | StripeAccount {
  if (input === undefined) return {}
  if (typeof input === 'string') return { accountId: input }
  if ('secretKey' in input) return input
  // An `H3Event` is a class instance; the resolver input is a plain object.
  if (Object.getPrototypeOf(input) === Object.prototype) return input as StripeAccountResolveInput
  return { event: input as H3Event }
}

/**
 * The Stripe account for a request, an account id or an account. Static mode always answers the `default` account
 * from runtime config. Dynamic mode asks the registered resolver and throws `404 not_found` when it has no account,
 * `501 not_configured` when no resolver is registered or the account has no secret key.
 */
export async function resolveStripeAccount(input?: StripeAccountInput): Promise<StripeAccount> {
  if (accountsMode === 'static') return staticStripeAccount()

  const resolved = toResolveInput(input)
  if ('secretKey' in resolved) return resolved
  if (resolved.accountId === undefined && !resolved.event) {
    throw notConfigured('Stripe accounts are `dynamic`: pass the request (or an account id) to find the Stripe account.')
  }
  const account = await resolveDynamicAccount(resolved)
  if (!account) {
    throw notFound(resolved.accountId !== undefined ? `Unknown Stripe account "${resolved.accountId}".` : 'No Stripe account for this request.')
  }
  if (!account.secretKey) {
    throw notConfigured(`Stripe account "${account.id}" has no secret key.`)
  }
  return account
}

/**
 * The Stripe account and its SDK client for a request (`event`), an account id or an account. Clients are cached
 * per account and API version, and use the fetch HTTP client (Cloudflare Workers compatible).
 *
 * ```ts
 * const { account, stripe } = await useStripeAccount(event)
 * ```
 */
export async function useStripeAccount(input?: StripeAccountInput): Promise<StripeAccountClient> {
  const account = await resolveStripeAccount(input)
  return { account, stripe: clientFor(account, useRuntimeConfig().stripe.apiVersion) }
}

/**
 * The shared Stripe SDK instance, configured from `runtimeConfig.stripe`. It uses the fetch HTTP
 * client, so it works on Cloudflare Workers as well as Node. Static mode only: in dynamic mode there is
 * no single account, use `useStripeAccount(event)`.
 */
export function useStripe(): Stripe {
  if (accountsMode === 'dynamic') {
    throw notConfigured('Stripe accounts are `dynamic`: use `await useStripeAccount(event)` to get the client of the request\'s account.')
  }
  return clientFor(staticStripeAccount(), useRuntimeConfig().stripe.apiVersion)
}

/**
 * The publishable key (`pk_...`) for the browser: from public runtime config in static mode, of the request's account
 * in dynamic mode (also served on `GET /api/stripe/publishable-key`). An empty string when none is set.
 */
export async function getStripePublishableKey(event?: H3Event): Promise<string> {
  if (accountsMode === 'static') return useRuntimeConfig().public.stripe?.publishableKey ?? ''
  return (await resolveStripeAccount(event)).publishableKey ?? ''
}

/**
 * Every account id, for work that is not tied to a request (scheduled tasks): `['default']` in static mode, the
 * resolver's `list()` in dynamic mode, or `null` when the resolver has no `list`.
 */
export async function listStripeAccountIds(): Promise<string[] | null> {
  if (accountsMode === 'static') return [DEFAULT_ACCOUNT_ID]
  const resolver = accountResolver()
  return resolver.list ? [...await resolver.list()] : null
}

type StripeCustomersTable = typeof stripeCustomers

/** `stripe_customers`, registered in dynamic mode only (typed as the sqlite table; the columns are the same). */
function stripeCustomersTable(): StripeCustomersTable {
  const table = (schema as unknown as { stripeCustomers?: StripeCustomersTable }).stripeCustomers
  if (!table) throw notConfigured('The `stripe_customers` table is missing: it is only registered with `stripe.settings.accounts: \'dynamic\'`.')
  return table
}

const escapeSearchValue = (value: string) => value.replace(/\\/g, '\\\\').replace(/'/g, '\\\'')

type CustomerUser = { id: number, email: string, name: string }

/** An existing customer with the user's email in this account, else a new one. */
async function findOrCreateCustomer(stripe: Stripe, user: CustomerUser): Promise<string> {
  const existing = await stripe.customers.search({
    query: `email:'${escapeSearchValue(user.email)}'`,
    limit: 1,
  })
  return existing.data[0]?.id ?? await createCustomer(stripe, user)
}

async function createCustomer(stripe: Stripe, user: CustomerUser): Promise<string> {
  return (await stripe.customers.create({
    email: user.email,
    name: user.name,
    metadata: { userId: String(user.id) },
  })).id
}

/**
 * Returns the Stripe customer id for a user, creating (and persisting) one when needed. Lookup
 * order: the stored id, then a Stripe customer search by email, then a new customer.
 * Safe to call lazily from consumers - there is no login coupling.
 *
 * Static mode stores the id in `users.stripeCustomerId`. Dynamic mode keeps one customer per account in
 * `stripe_customers`, for the account in `options` (`account`, or the request's account through `event`).
 */
export async function ensureStripeCustomer(userId: number, options: StripeAccountOptions = {}): Promise<string> {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1)
  if (!user) {
    throw notFound('User not found.')
  }

  if (accountsMode === 'dynamic') {
    return ensureAccountCustomer(user, options)
  }

  if (user.stripeCustomerId) return user.stripeCustomerId

  const { stripe } = await useStripeAccount(options.account ?? options.event)
  const customerId = await findOrCreateCustomer(stripe, user)

  // Guard against two concurrent calls: only the first writer wins, everyone returns the winner.
  const [updated] = await db.update(schema.users)
    .set({ stripeCustomerId: customerId })
    .where(and(eq(schema.users.id, userId), isNull(schema.users.stripeCustomerId)))
    .returning({ stripeCustomerId: schema.users.stripeCustomerId })
  if (updated?.stripeCustomerId) return updated.stripeCustomerId

  const [winner] = await db.select({ stripeCustomerId: schema.users.stripeCustomerId })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1)
  return winner?.stripeCustomerId ?? customerId
}

async function ensureAccountCustomer(user: CustomerUser, options: StripeAccountOptions): Promise<string> {
  const table = stripeCustomersTable()
  const { account, stripe } = await useStripeAccount(options.account ?? options.event)
  const stored = async () => {
    const [row] = await db.select({ customerId: table.customerId }).from(table)
      .where(and(eq(table.accountId, account.id), eq(table.userId, user.id)))
      .limit(1)
    return row?.customerId
  }
  const link = (customerId: string) => db.insert(table)
    .values({ accountId: account.id, userId: user.id, customerId })
    .onConflictDoNothing()

  const known = await stored()
  if (known) return known

  // Concurrent calls: the first insert wins (primary key account + user), everyone returns the winner.
  await link(await findOrCreateCustomer(stripe, user))
  const winner = await stored()
  if (winner) return winner

  // The customer found by email is linked to another user of this account: give this user a customer of their own.
  await link(await createCustomer(stripe, user))
  const created = await stored()
  if (!created) throw notFound('Could not link a Stripe customer to the user.')
  return created
}

/**
 * Resolves the local user owning a Stripe customer id, or `null` if none is linked. Dynamic mode looks in the account
 * given in `options` (`account`, or the request's account through `event`), or in every account without one.
 */
export async function getStripeCustomerUser(customerId: string, options: StripeAccountOptions = {}) {
  if (accountsMode === 'static') {
    const [user] = await db.select().from(schema.users).where(eq(schema.users.stripeCustomerId, customerId)).limit(1)
    return user ?? null
  }

  const table = stripeCustomersTable()
  const accountId = typeof options.account === 'string'
    ? options.account
    : options.account?.id ?? (options.event ? (await resolveStripeAccount(options.event)).id : undefined)
  const [row] = await db.select({ user: schema.users }).from(table)
    .innerJoin(schema.users, eq(schema.users.id, table.userId))
    .where(accountId === undefined
      ? eq(table.customerId, customerId)
      : and(eq(table.accountId, accountId), eq(table.customerId, customerId)))
    .limit(1)
  return row?.user ?? null
}
