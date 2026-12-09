import type { Nuxt } from '@nuxt/schema'
import type { RegisteredStripeAccountResolver, StripeAccountResolver, StripeAccountsMode } from '../../types'

export type RegisterStripeAccountResolverOptions = RegisteredStripeAccountResolver

let runtimeResolver: StripeAccountResolver | undefined

/**
 * Sets the Stripe account resolver of `dynamic` mode at runtime, from a Nitro plugin of the host app, and returns it.
 * It wins over a resolver registered at build time. Because it returns its argument, it also types the default
 * export of a resolver file registered with `registerStripeAccountResolver`.
 *
 * ```ts
 * // server/plugins/stripe-accounts.ts
 * export default defineNitroPlugin(() => {
 *   defineStripeAccountResolver({
 *     async resolve({ event, accountId }) {
 *       const tenant = accountId ? await findTenant(accountId) : event ? await tenantOf(event) : null
 *       return tenant ? { id: tenant.id, secretKey: await decrypt(tenant.stripeSecretKey), webhookSecret: ... } : null
 *     },
 *     list: async () => (await listTenants()).map(tenant => tenant.id),
 *   })
 * })
 * ```
 */
export function defineStripeAccountResolver(resolver: StripeAccountResolver): StripeAccountResolver {
  runtimeResolver = resolver
  return resolver
}

/** The resolver set through `defineStripeAccountResolver`, if any. Internal: used by the server utils. */
export function getRuntimeStripeAccountResolver(): StripeAccountResolver | undefined {
  return runtimeResolver
}

/**
 * Build-time API to register the Stripe account resolver of `dynamic` mode from a module (or a host app module).
 * `file` is an absolute path to a file whose default export is a `StripeAccountResolver`; it is bundled into the
 * server (no runtime scanning). The last registration wins.
 *
 * ```ts
 * registerStripeAccountResolver(nuxt, { file: resolver.resolve('./runtime/server/stripe-accounts') })
 * ```
 */
export function registerStripeAccountResolver(nuxt: Nuxt, options: RegisterStripeAccountResolverOptions): void {
  nuxt.options.stripe ||= {}
  nuxt.options.stripe._accountResolver = { file: options.file }
}

/**
 * The accounts mode the app configured (`stripe.settings.accounts`), for modules that store per-account data only in
 * `dynamic` mode. Build time, from any module's `setup()`.
 */
export function getStripeAccountsModeOf(nuxt: Nuxt): StripeAccountsMode {
  return nuxt.options.stripe?.settings?.accounts === 'dynamic' ? 'dynamic' : 'static'
}
