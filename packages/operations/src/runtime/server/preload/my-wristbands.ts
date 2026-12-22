import type { H3Event } from 'h3'
import { operationWristbandsAccess } from '../../access'
import type { MyOperationWristbandDto } from '../../../types'

/** The body of the module's own route and the dashboard preload's `operations:dashboard:wristbands`, so both always return the same thing. */
export default async function myWristbands(event: H3Event): Promise<MyOperationWristbandDto[]> {
  const principal = await authorize(event, operationWristbandsAccess.permissions.me)
  return await listMyOperationWristbands(Number(principal.user.id))
}
