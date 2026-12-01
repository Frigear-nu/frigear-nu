import { created } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { numberCreateSchema } from '../../schemas'

// Adds a number of an API provider (phone lines come from pairing).
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:write'])
  const body = await readValidatedBody(event, numberCreateSchema.parse)
  return created(event, await smsCreateNumber(body))
})
