import { sqliteTable, text, integer, index, primaryKey } from 'drizzle-orm/sqlite-core'

// One row per action a module recorded for the feed (`feed: true` in its catalogue). No foreign keys to the records it
// names: an entry outlives them, until the `activity:prune` task removes it.
export const activityEntries = sqliteTable('activity_entries', {
  /** `act_` + random id. */
  id: text().primaryKey(),
  /** What happened, as `<module>.<thing>.<verb>` (`crew.member.approved`). */
  action: text().notNull(),
  /** The module that recorded it (`crew`). */
  module: text().notNull(),
  /** The user who did it, as text; `null` for the system. */
  actorId: text(),
  /** What it was done to (`crew-member`, `form`) and a short name of it (a team's or form's name, one text or one per locale), when it was one record. */
  targetType: text(),
  targetId: text(),
  targetLabel: text({ mode: 'json' }).$type<string | Record<string, string>>(),
  /** Where staff open the record (`/admin/forms/frm_1`), without the locale prefix; `null` when it has no page. */
  targetPath: text(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
}, t => [
  index('activity_entries_created_idx').on(t.createdAt),
  index('activity_entries_actor_idx').on(t.actorId, t.createdAt),
])

// Who an entry is for: the operations, teams or users it happened in (`recordAction`'s `scopes`). A viewer sees the
// entries whose scopes meet their own (`activity:scopes:resolve`).
export const activityScopes = sqliteTable('activity_scopes', {
  entryId: text().notNull().references(() => activityEntries.id, { onDelete: 'cascade' }),
  scopeType: text().notNull(),
  scopeId: text().notNull(),
}, t => [
  primaryKey({ columns: [t.entryId, t.scopeType, t.scopeId] }),
  index('activity_scopes_scope_idx').on(t.scopeType, t.scopeId, t.entryId),
])
