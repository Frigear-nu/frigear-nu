import { smsAccess } from '../../../access'

// The latest broadcasts with their counts.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions.broadcast)
  return smsListBroadcasts()
})
