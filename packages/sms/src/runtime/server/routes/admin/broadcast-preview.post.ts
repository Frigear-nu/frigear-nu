import { smsAccess } from '../../../access'
import { broadcastPreviewSchema } from '../../schemas'

// How many numbers an audience reaches, and how many people it leaves out (no phone, SMS turned off).
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions.broadcast)
  const { audience } = await readValidatedBody(event, broadcastPreviewSchema.parse)
  return smsBroadcastPreview(event, audience)
})
