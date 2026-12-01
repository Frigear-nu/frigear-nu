// Build-time utils and pure helpers, safe to import from another module's `setup()` (no `@nuxt/kit` import) as well as
// from the Vue app and Nitro code.
import type { Nuxt } from '@nuxt/schema'
import type { SmsExtension, SmsProviderAdapter, SmsProviderRegistration } from '../../types'

export * from './api'
export * from './phone'
export { buildSmsRegistry, SMS_PROVIDER_TYPE } from './registry'
export type { BuiltSmsRegistry } from './registry'
export { parseTwilioForm, twilioSignature, verifyTwilioSignature, twilioStatus } from './twilio'

export type * from '../../types'

/** The notify topic of light mass sends: people can turn SMS off for it on their account. */
export const SMS_BROADCAST_TOPIC = 'sms.broadcast'

/** The push owner type of paired phones (`@frigear-nu/push`, `registerPushDeviceForOwner`). */
export const SMS_PUSH_OWNER_TYPE = 'sms-device'

/** The prefix of a paired phone's token: `smd_` and 43 random characters. */
export const SMS_DEVICE_TOKEN_PREFIX = 'smd_'

/**
 * Types a provider adapter: the default export of the server file a provider registration names.
 *
 * ```ts
 * export default defineSmsProvider({
 *   async send({ provider, number, message }) {
 *     const sent = await $fetch('https://sms.example/send', { method: 'POST', headers: { authorization: `Bearer ${provider.secrets.apiKey}` }, body: { from: number.number, to: message.to, text: message.body } })
 *     return { externalId: sent.id }
 *   },
 * })
 * ```
 */
export const defineSmsProvider = (adapter: SmsProviderAdapter): SmsProviderAdapter => adapter

/** Types a provider registration (for registrations kept in their own file). */
export const defineSmsProviderRegistration = (provider: SmsProviderRegistration): SmsProviderRegistration => provider

type SmsInNuxt = { sms?: { _extensions?: SmsExtension[] } | false }

/**
 * Registers provider types from a module's `setup()`. Order between modules does not matter: SMS reads them once every
 * module is done. A type that exists already is replaced; an invalid one fails the build.
 *
 * ```ts
 * import { extendSms } from '@frigear-nu/sms/utils'
 *
 * extendSms(nuxt, {
 *   providers: [{ type: 'acme', label: 'Acme SMS', adapter: resolver.resolve('./runtime/sms/acme'), configSchema: [{ key: 'apiKey', label: 'API key', secret: true, required: true }] }],
 * })
 * ```
 */
export function extendSms(nuxt: Nuxt, extension: SmsExtension): void {
  const options = nuxt.options as unknown as SmsInNuxt
  if (options.sms === false) return
  options.sms ||= {}
  const list = options.sms._extensions ||= []
  list.push({ providers: [...(extension.providers ?? [])] })
}
