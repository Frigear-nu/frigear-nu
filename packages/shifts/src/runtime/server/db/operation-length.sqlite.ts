import { sqliteTable, integer } from 'drizzle-orm/sqlite-core'

// Added to the operation only when the shifts module is installed. Null means no corresponding bound.
export const operations = sqliteTable('operations', {
  minShiftMinutes: integer(),
  maxShiftMinutes: integer(),
})
