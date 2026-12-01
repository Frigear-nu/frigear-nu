import { fileURLToPath } from 'node:url'
import type { ModuleDependencyMeta } from '@nuxt/schema'

// Build-time helpers of the module, pure so they can be tested without a Nuxt build.

/** The file notify's `#notify/sms-driver` points at when SMS is installed (see `runtime/server/notify-driver.ts`). */
export const SMS_NOTIFY_DRIVER = fileURLToPath(new URL('./runtime/server/notify-driver', import.meta.url))

/** The modules Nuxt installs for SMS. */
export const smsModuleDependencies: Record<string, ModuleDependencyMeta> = {
  '@frigear-nu/module-kit': { version: '>=0.0.1' },
  '@frigear-nu/auth': { version: '>=0.0.1' },
  // SMS is notify's SMS driver: `dispatchSMSNotification` and the SMS channel of `notifyUser` go out through `sendSms`.
  // A `notify.sms.driver` the app sets wins.
  '@frigear-nu/notify': { version: '>=0.0.1', defaults: { sms: { driver: SMS_NOTIFY_DRIVER } } },
  '@frigear-nu/ui': { version: '>=0.0.1' },
  // The database (`sms.database`), push to the phones, the inbox channel, and the admin pages and menu item.
  '@nuxthub/core': { version: '>=0.10', optional: true },
  '@frigear-nu/push': { version: '>=0.0.1', optional: true },
  '@frigear-nu/inbox': { version: '>=0.0.1', optional: true },
  '@frigear-nu/admin': { version: '>=0.0.0', optional: true },
  '@frigear-nu/menu': { version: '>=0.0.1', optional: true },
}

/**
 * Whether SMS uses the database: `'auto'` (the default) follows `hub.db`, `true` requires it, `false` never. Throws for
 * `true` without `hub.db`, so a misconfigured app fails at build time rather than on its first message.
 */
export function resolveSmsDatabase(option: 'auto' | boolean | undefined, hasHubDb: boolean): boolean {
  const value = option ?? 'auto'
  if (value === true && !hasHubDb) {
    throw new Error('[@frigear-nu/sms] `sms.database: true` needs a database: configure `hub.db` (@nuxthub/core), or set `sms.database: false`.')
  }
  return value === 'auto' ? hasHubDb : value
}
