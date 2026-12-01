import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core'

// Registered only with `users.terms`. Append-only: one row per acceptance of the terms, never updated or deleted
// (except with the user: `users:deleted`). The latest acceptance is also on the user (`acceptedTermsAt`,
// `acceptedTermsVersion`).
export const userTermsAcceptances = sqliteTable('user_terms_acceptances', {
  id: integer().primaryKey({ autoIncrement: true }),
  // The user (`users.id`). No foreign key: the users table is generated into another file. Deleted with the user.
  userId: integer().notNull(),
  // The front matter `version` of the terms accepted.
  version: text().notNull(),
  // The locale of the text accepted, and the SHA-256 (hex) of that file at build time: the proof of the exact text.
  locale: text().notNull(),
  contentHash: text().notNull(),
  // Epoch milliseconds, set by the server.
  acceptedAt: integer().notNull(),
  // `sign-up` (the registration form) or `prompt` (a signed-in user accepting new terms).
  source: text().$type<'sign-up' | 'prompt' | 'oauth'>().notNull(),
  // HMAC-SHA-256 (hex) of the request's IP address, never the address; null without one.
  ipHash: text(),
  // The request's User-Agent, cut to 512 characters.
  userAgent: text(),
}, t => [
  index('user_terms_acceptance_user_idx').on(t.userId),
])
