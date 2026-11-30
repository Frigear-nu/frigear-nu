import { smsDb } from '#sms/db'
import { notConfigured } from '@frigear-nu/module-kit/server'

// The database is optional (`sms.database`): `#sms/db` is NuxtHub's `db` and `schema` with it, and `null` without, so
// nothing imports `@nuxthub/db` in an app that keeps SMS to config providers.

/** Whether SMS stores providers, phones and messages (`sms.database`). */
export const smsHasDatabase = (): boolean => !!smsDb

/** NuxtHub's `db` and `schema`; 501 `not_configured` without the database. */
export function useSmsDb(): NonNullable<typeof smsDb> {
  if (!smsDb) throw notConfigured('SMS has no database: set `sms.database` (it needs `hub.db`).')
  return smsDb
}
