import { pgTable, text, serial, bigint, timestamp, boolean, index } from 'drizzle-orm/pg-core'

// Credentials (`password`, `emailVerifiedAt`, `lastLoginAt`) are added by `@frigear-nu/auth`, other modules extend the
// table with their own columns.
export const users = pgTable('users', {
  id: serial().primaryKey(),
  name: text().notNull(),
  // What the user likes to be called, next to their name (at most 50 characters).
  nickname: text(),
  // `name` and `nickname` folded for search (`searchText` of `@frigear-nu/module-kit/server`), written with them
  // (`withUserSearchText`): `searchUserRefs` and other modules' user searches match it.
  searchText: text().notNull().default(''),
  email: text().notNull().unique(),
  avatar: text(),
  // Personal data: shown to staff with `users:pii` only, and to other modules' staff through their own `:pii`.
  phone: text(),
  // The person's id in an external system (e.g. an event's volunteer system), trimmed, at most 64 characters. Typed in
  // by the user or staff, so not unique: imports matching on it report duplicates. Personal data, like `phone`.
  peopleNumber: text(),
  // The user's own choices: no photos with them as the main subject, and no tagging of them in posts and photos online.
  // Staff and team leads see them; only the user changes them.
  photoOptOut: boolean().notNull().default(false),
  tagOptOut: boolean().notNull().default(false),
  // The user's language (an i18n locale code such as `da`, or a short BCP-47 tag): messages to them use it.
  locale: text(),
  acceptedTermsAt: bigint('accepted_terms_at', { mode: 'number' }),
  createdAt: timestamp({ withTimezone: true }).notNull().$defaultFn(() => new Date()),
  updatedAt: timestamp({ withTimezone: true }).notNull().$onUpdateFn(() => new Date()),
}, t => [
  index('users_people_number_idx').on(t.peopleNumber),
])
