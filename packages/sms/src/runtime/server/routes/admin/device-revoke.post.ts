import { idParams } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'

// Revokes a phone's token at once; it must be paired again.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:write'])
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  return smsRevokeDevice(id, event)
})
