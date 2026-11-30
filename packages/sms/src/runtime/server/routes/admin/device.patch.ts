import { idParams } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { devicePatchSchema } from '../../schemas'

// Renames a phone, moves it to an operation, or changes its channels.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:write'])
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const body = await readValidatedBody(event, devicePatchSchema.parse)
  return smsUpdateDevice(id, body)
})
