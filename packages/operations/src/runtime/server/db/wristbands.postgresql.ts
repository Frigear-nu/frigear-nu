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
  /**
   * The printed (barcode) number, trimmed, encrypted (`v1.<iv>.<ciphertext>`, AES-GCM, bound to the operation and the
   * field). A row whose `numberHash` is still null holds it in plain text (added before encryption): it is sealed on
   * first access.
   */
  number: text().notNull(),
  /** HMAC of the normalised number, keyed per operation: what lookups and the unique index use. */
  numberHash: text(),
  /** The chip's UID (uppercase hex without separators, 8, 14 or 20 characters), encrypted like `number`. */
  nfcUid: text(),
  /** HMAC of the normalised UID, keyed per operation. Unique per operation. */
  nfcUidHash: text(),
  /** `active | lost | revoked`. One active band per person per operation. */
  status: text().notNull().default('active'),
  note: text(),
  /** `manual | import | self` (the person registered it themselves) `| station` (staff paired it in the app). */
  source: text().notNull().default('manual'),
  createdAt: timestamp({ withTimezone: true }).notNull().$defaultFn(() => new Date()),
  /** The user who added it: staff, or the person themselves for `self`. */
  createdBy: integer(),
  /** When it was marked lost or revoked. */
  revokedAt: timestamp({ withTimezone: true }),
  /** The user who marked it lost, revoked it or released it (staff). Null for bands from before it was recorded. */
  revokedBy: integer(),
  /**
   * Why it left use: `lost | revoked` (staff marked it), `replaced` (the person got a new band) or `taken_over` (another
   * band took its number or chip). Null while active, and for bands from before it was recorded.
   */
  revokedReason: text(),
  updatedAt: timestamp({ withTimezone: true }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
}, t => [
  uniqueIndex('operation_wristband_number_unique').on(t.operationId, t.numberHash),
  uniqueIndex('operation_wristband_nfc_unique').on(t.operationId, t.nfcUidHash),
  index('operation_wristband_user_idx').on(t.userId),
  // One active band per person per operation; the routes check it first and answer 409 `wristband_active_exists`. The
  // condition names `status` as raw SQL: one word, so the same column with camelCase and snake_case column names.
  uniqueIndex('operation_wristband_active_unique').on(t.operationId, t.userId).where(sql`status = 'active'`),
])
