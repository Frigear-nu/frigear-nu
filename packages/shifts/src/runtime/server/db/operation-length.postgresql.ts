import { pgTable, integer } from 'drizzle-orm/pg-core'

// Added to the operation only when the shifts module is installed. Null means no corresponding bound.
export const operations = pgTable('operations', {
  minShiftMinutes: integer(),
  maxShiftMinutes: integer(),
})
