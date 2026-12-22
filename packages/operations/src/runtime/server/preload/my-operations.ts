import type { H3Event } from 'h3'
import { operationsAccess } from '../../access'
import type { OperationDto } from '../../../types'

/** The body of the module's own route and the dashboard preload's `operations:dashboard:upcoming`, so both always return the same thing. */
export default async function myOperations(event: H3Event): Promise<OperationDto[]> {
  const principal = await authorize(event, operationsAccess.permissions.read)
  return (await listParticipatingOperations(event, principal.user.id)).map(toOperationDto)
}
