import { boolean, index, pgTable, text } from 'drizzle-orm/pg-core'

// The postgresql twin of `extend.sqlite.ts` (the website runs sqlite): Frigear's own columns on `users`, with the names
// migration 0034 gave them.
export const users = pgTable('users', {
  peopleNumber: text(),
  photoOptOut: boolean().notNull().default(false),
  tagOptOut: boolean().notNull().default(false),
}, t => [
  index('users_people_number_idx').on(t.peopleNumber),
])
