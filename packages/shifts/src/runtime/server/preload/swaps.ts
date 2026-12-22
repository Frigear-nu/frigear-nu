import type { H3Event } from 'h3'
import { shiftsAccess } from '../../access'
import type { ShiftSwapDto } from '../../../types'

/** The body of the module's own route and the dashboard preload's `shifts:swaps`, so both always return the same thing. */
export default async function availableSwaps(event: H3Event): Promise<ShiftSwapDto[]> {
  const principal = await authorize(event, shiftsAccess.permissions.read)
  return shiftsAvailableSwaps(event, Number(principal.user.id))
}
