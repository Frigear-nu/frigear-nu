import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const donations = sqliteTable('donations', {
  id: text().primaryKey(),
  recipientName: text().notNull(),
  recipientUrl: text(),
  recipientLogoUrl: text(),
  amountOre: integer().notNull(),
  donatedOn: text().notNull(),
  operationId: text(),
  note: text(),
  public: integer({ mode: 'boolean' }).notNull().default(false),
}, table => [
  index('donations_date_idx').on(table.donatedOn, table.id),
  index('donations_public_date_idx').on(table.public, table.donatedOn, table.id),
])
