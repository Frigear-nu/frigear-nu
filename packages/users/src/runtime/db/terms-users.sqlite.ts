import { sqliteTable, text } from 'drizzle-orm/sqlite-core'

// Added to `users` only with `users.terms`: the version of the latest terms the user accepted, written with the
// existing `acceptedTermsAt` (the full history is `user_terms_acceptances`).
export const users = sqliteTable('users', {
  acceptedTermsVersion: text('accepted_terms_version'),
})
