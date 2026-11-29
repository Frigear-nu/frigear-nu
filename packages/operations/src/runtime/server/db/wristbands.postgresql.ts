import { pgTable, text, integer, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

// The wristbands handed out at an operation: one printed number (and the band's NFC chip, when it has one) linked to a
// person. Registered only when `@frigear-nu/users` is installed (`userId` is a `users.id`, without a foreign key, like
// every module table that names a user).
export const operationWristbands = pgTable('operation_wristbands', {
  /** `owb_` + random id. */
  id: text().primaryKey(),
  /** The `operations.id` the band belongs to. Deleted with the operation. */
  operationId: text().notNull(),
  /** The person wearing it (`users.id`). Deleted with the user. */
  userId: integer().notNull(),
  /** The printed (barcode) number, as staff typed or imported it. Unique per operation. */
  number: text().notNull(),
  /** The chip's UID: uppercase hex without separators, 8, 14 or 20 characters. Unique per operation. */
  nfcUid: text(),
  /** `active | lost | revoked`. One active band per person per operation. */
  status: text().notNull().default('active'),
  note: text(),
  /** `manual | import`. */
  source: text().notNull().default('manual'),
  createdAt: timestamp({ withTimezone: true }).notNull().$defaultFn(() => new Date()),
  /** The staff user who added it. */
  createdBy: integer(),
  /** When it was marked lost or revoked. */
  revokedAt: timestamp({ withTimezone: true }),
  updatedAt: timestamp({ withTimezone: true }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  uniqueIndex('operation_wristband_number_unique').on(t.operationId, t.number),
  uniqueIndex('operation_wristband_nfc_unique').on(t.operationId, t.nfcUid),
  index('operation_wristband_user_idx').on(t.userId),
  // One active band per person per operation; the routes check it first and answer 409 `wristband_active_exists`. The
  // condition names `status` as raw SQL: one word, so the same column with camelCase and snake_case column names.
  uniqueIndex('operation_wristband_active_unique').on(t.operationId, t.userId).where(sql`status = 'active'`),
])
