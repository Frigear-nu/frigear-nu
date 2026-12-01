import { apiError, created } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../access'
import type { MyOperationWristbandDto } from '../../../../types'

/** Self-registrations one person may try in a window: room for typos, not for guessing numbers. */
const SELF_REGISTER_LIMIT = { max: 10, windowSeconds: 15 * 60 }

// The caller links their own wristband (`source: 'self'`): the number written on the band and the chip's UID the phone
// read, both required (400 without `nfcUid`). Only at a current operation they take part in (403 `not_participating`), one active band per person and
// operation (409 `wristband_active_exists`: staff replace it), and a number or UID that is another band's is 409
// `wristband_taken`, without saying which. Counted per person (429 `rate_limited`, with the auth rate limits on).
export default defineEventHandler(async (event): Promise<MyOperationWristbandDto> => {
  const principal = await authorize(event, operationWristbandsAccess.permissions.register)
  const userId = Number(principal.user.id)
  await enforceAuthCustomRateLimit(event, { key: `operations:wristbands-self:${userId}`, scope: 'global', ...SELF_REGISTER_LIMIT })
  const body = await readValidatedBody(event, operationWristbandRegisterSchema.parse)

  const operation = (await currentOperationsOfOperationWristbandUser(event, userId)).find(candidate => candidate.id === body.operationId)
  if (!operation) throw apiError(403, 'not_participating', 'You can only add a wristband for a current operation you take part in.')

  let row
  try {
    row = await createOperationWristband({
      operationId: operation.id,
      userId,
      number: body.number,
      nfcUid: body.nfcUid ?? null,
      source: 'self',
      createdBy: userId,
    })
  }
  catch (error) {
    throw toSelfServiceOperationWristbandError(error)
  }
  const [opened] = await openOperationWristbandRows([row])
  return created(event, toMyOperationWristbandDto(opened!, operation))
})
