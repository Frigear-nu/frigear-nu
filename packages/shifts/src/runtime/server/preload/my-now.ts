import type { H3Event } from 'h3'
import { shiftsAccess } from '../../access'
import type { ShiftsMyNowDto } from '../../../types'

/** The body of the module's own route and the dashboard preload's `shifts:dashboard:on-now`, so both always return the same thing. */
export default async function myTeamsOnNow(event: H3Event): Promise<ShiftsMyNowDto> {
  const principal = await authorize(event, shiftsAccess.permissions.read)
  return shiftsMyNow(event, Number(principal.user.id))
}
