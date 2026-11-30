import { z } from 'zod'
import { idParams } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../../access'

const querySchema = z.object({ q: z.string().trim().max(200).default('') })

// Finds people to give a wristband (at most 20), for the person picker of the wristband form: name, nickname or email.
// The wristband permission is a `:pii` one, so the answer carries the emails.
export default defineEventHandler(async (event) => {
  const permission = operationWristbandsAccess.permissions.pii
  await authorize(event, permission)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { q } = await getValidatedQuery(event, querySchema.parse)
  const operation = await getOperationOr404(id)
  await authorize(event, permission, operation)
  const refs = await searchUserRefs(q, { pii: true, limit: 20 })
  return refs.map(ref => ({ id: ref.id, name: ref.name, email: ref.email, avatar: ref.avatar }))
})
