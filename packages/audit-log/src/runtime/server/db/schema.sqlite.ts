import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core'

// One row per audited action. Append-only: no route updates or deletes a row; only the `audit:prune` task removes rows
// older than `auditLog.retentionDays`. No foreign keys: the log outlives the users and records it names.
export const auditLog = sqliteTable('audit_log', {
  /** `aud_` + random id. */
  id: text().primaryKey(),
  /** What happened, as `<module>.<thing>.<verb>` (`subscriptions.members.exported`). */
  action: text().notNull(),
  /** `download | change | access | security | other`: the viewer's filter ("Downloads"). */
  kind: text().notNull(),
  /** The module that recorded it (`subscriptions`). */
  module: text().notNull(),
  /** The user who did it, as text; `null` for the system (a task, a webhook) and for anonymous callers. */
  actorId: text(),
  /** How the actor called: `session | token | oauth | system | anonymous`. */
  credential: text().notNull(),
  /** What it was done to (`subscription-plan`, `aud_…`), when it was one record. */
  targetType: text(),
  targetId: text(),
  /** Filters, a row count, a format: never free-text search terms or personal data. */
  data: text({ mode: 'json' }).$type<Record<string, unknown>>(),
  createdAt: integer({ mode: 'timestamp' }).notNull().$defaultFn(() => new Date()),
}, t => [
  index('audit_log_created_idx').on(t.createdAt),
  index('audit_log_action_idx').on(t.action, t.createdAt),
  index('audit_log_actor_idx').on(t.actorId, t.createdAt),
  index('audit_log_target_idx').on(t.targetType, t.targetId),
])
