import myChecklists from '../../preload/my-checklists'
import type { HelpChecklistDto } from '../../../../types'

// The onboarding checklists the caller may see, with the articles in them they may read and which they have read.
export default defineEventHandler(async (event): Promise<HelpChecklistDto[]> => {
  setResponseHeader(event, 'cache-control', 'private, no-store')
  return myChecklists(event)
})
