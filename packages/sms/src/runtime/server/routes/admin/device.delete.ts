import { idParams, noContent } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'

// Deletes a phone and its lines; its waiting messages fail over to other numbers.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:write'])
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  await smsDeleteDevice(id, event)
  return noContent(event)
})
