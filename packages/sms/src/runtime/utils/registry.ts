import type { SmsExtension, SmsProviderRegistration, SmsProviderTypeDto } from '../../types'

/** Provider types: lower case words joined by `.`, `_` or `-` (`twilio`, `acme.sms`). */
export const SMS_PROVIDER_TYPE = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/

/** The built registry: what the admin sees of each type, and the server file of each adapter. */
export type BuiltSmsRegistry = {
  types: Record<string, SmsProviderTypeDto>
  adapters: Record<string, string>
}

/**
 * Merges provider registrations in order (built-ins, then every `extendSms` call, then the host's own): a later one with
 * the same type replaces an earlier one. Returns the issues of invalid ones instead of throwing.
 */
export function buildSmsRegistry(extensions: SmsExtension[]): { registry: BuiltSmsRegistry, issues: string[] } {
  const issues: string[] = []
  const merged = new Map<string, SmsProviderRegistration>()
  for (const extension of extensions) {
    for (const provider of extension.providers ?? []) {
      const type = typeof provider?.type === 'string' ? provider.type : ''
      if (!SMS_PROVIDER_TYPE.test(type)) {
        issues.push(`provider "${type}": the type must be lower case words joined by ".", "_" or "-"`)
        continue
      }
      if (!provider.label) {
        issues.push(`provider "${type}": a label is required`)
        continue
      }
      if (typeof provider.adapter !== 'string' || !provider.adapter) {
        issues.push(`provider "${type}": \`adapter\` must be the path of a server file default-exporting defineSmsProvider()`)
        continue
      }
      const keys = (provider.configSchema ?? []).map(field => field?.key)
      if (keys.some(key => typeof key !== 'string' || !/^[a-z][a-zA-Z0-9]*$/.test(key))) {
        issues.push(`provider "${type}": every configSchema field needs a camelCase \`key\``)
        continue
      }
      merged.set(type, provider)
    }
  }
  const registry: BuiltSmsRegistry = { types: {}, adapters: {} }
  for (const [type, provider] of merged) {
    registry.types[type] = {
      type,
      label: provider.label,
      ...(provider.icon ? { icon: provider.icon } : {}),
      configSchema: provider.configSchema ?? [],
      creatable: type !== 'device',
    }
    registry.adapters[type] = provider.adapter
  }
  return { registry, issues }
}
