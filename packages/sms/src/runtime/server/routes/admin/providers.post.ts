import { created } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { providerCreateSchema } from '../../schemas'

// Adds a provider; its secret settings are stored encrypted.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:write'])
  const body = await readValidatedBody(event, providerCreateSchema.parse)
  return created(event, await smsCreateProvider(body))
})
