import { idParams } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import { numberPatchSchema } from '../../schemas'

// Changes a number: label, what it does, its operation, priority; a phone line's number when the SIM does not know it.
export default defineEventHandler(async (event) => {
  await authorize(event, smsAccess.permissions['system-admin:write'])
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const body = await readValidatedBody(event, numberPatchSchema.parse)
  const { number, ...rest } = body
  return smsUpdateNumber(id, { ...rest, ...(number !== undefined ? { number: number ?? '' } : {}) })
})
