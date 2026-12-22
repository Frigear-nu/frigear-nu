import type { H3Event } from 'h3'
import { shiftsAccess } from '../../access'
import type { MyShiftDto } from '../../../types'

/** The dashboard preload's `shifts:dashboard:next`: `GET /api/shifts/me` from now on, what the "next shift" item asks for. */
export default async function myNextShifts(event: H3Event): Promise<MyShiftDto[]> {
  const principal = await authorize(event, shiftsAccess.permissions.read)
  return shiftsMyShifts(Number(principal.user.id), { from: new Date() })
}
