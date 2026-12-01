import { idParams, noContent } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'

export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:write'])
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  await smsDeleteNumber(id)
  return noContent(event)
})
