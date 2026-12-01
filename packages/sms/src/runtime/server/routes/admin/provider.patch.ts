import { idParams } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { providerPatchSchema } from '../../schemas'

// Changes a database provider; a secret left out keeps its value. Config providers answer 404.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:write'])
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const body = await readValidatedBody(event, providerPatchSchema.parse)
  return smsUpdateProvider(id, body)
})
