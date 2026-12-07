import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// Frigear's own columns on `@frigear-nu/users`' `users` table, merged in by module-kit. The names (columns and index)
// are the ones migration 0034 created when the users module still owned them, so nothing is migrated.
export const users = sqliteTable('users', {
  // The person's id in the volunteer system (`normalizePeopleNumber`: trimmed, at most 64 characters). Typed in by the
  // user or staff, so not unique: the wristband import reports a shared one as ambiguous.
  peopleNumber: text(),
  // The user's own choices: no photos with them as the main subject, and no tagging of them in posts and photos online.
  // Staff see them; only the user changes them.
  photoOptOut: integer({ mode: 'boolean' }).notNull().default(false),
  tagOptOut: integer({ mode: 'boolean' }).notNull().default(false),
}, t => [
  index('users_people_number_idx').on(t.peopleNumber),
])

export const formSubmissions = sqliteTable('form_submissions', {
  // The assembly year is an explicit staff decision. Null keeps the submission private.
  assemblyYear: integer(),
}, t => [index('form_submission_assembly_year_idx').on(t.assemblyYear)])
