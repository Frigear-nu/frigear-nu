import { boolean, index, integer, pgTable, text } from 'drizzle-orm/pg-core'

export const donations = pgTable('donations', {
  id: text().primaryKey(),
  recipientName: text().notNull(),
  recipientUrl: text(),
  recipientLogoUrl: text(),
  amountOre: integer().notNull(),
  donatedOn: text().notNull(),
  operationId: text(),
  note: text(),
  public: boolean().notNull().default(false),
}, table => [
  index('donations_date_idx').on(table.donatedOn, table.id),
  index('donations_public_date_idx').on(table.public, table.donatedOn, table.id),
])
