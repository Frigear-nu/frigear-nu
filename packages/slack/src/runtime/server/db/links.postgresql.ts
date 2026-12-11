import { pgTable, text, integer, primaryKey, index, timestamp } from 'drizzle-orm/pg-core'

// One app user per Slack user of a workspace (or org, for an org-wide install). There is deliberately no foreign key to
// `users` (another module's table). `source` says how the link was made: the connect flow (`link`) or, later, Sign in
// with Slack (`oidc`), which yields the same (team, Slack user) pair.
export const slackUserLinks = pgTable('slack_user_links', {
  teamId: text('team_id').notNull(),
  slackUserId: text('slack_user_id').notNull(),
  enterpriseId: text('enterprise_id'),
  userId: integer('user_id').notNull(),
  source: text('source').notNull().default('link'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().$defaultFn(() => new Date()),
}, t => [
  primaryKey({ columns: [t.teamId, t.slackUserId] }),
  index('slack_user_links_user_idx').on(t.userId),
])
