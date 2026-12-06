import type { FormsAdminSummaryDto } from '../../../../types'

// New submissions of the last 7 days (against the 7 before), the busiest forms and the failed deliveries, over the
// forms the caller manages, for the admin dashboard. `forms:manage`, narrowed like the forms list
// (`forms:list:filter`).
export default defineEventHandler(async (event): Promise<FormsAdminSummaryDto> => {
  await authorize(event, 'forms:manage')
  return formsAdminSummary(event)
})
