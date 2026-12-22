import type { H3Event } from 'h3'
import { crewAccess } from '../../access'
import type { MyCrewDto } from '../../../types'

/** The body of the module's own route and the dashboard preload's `crew:me`, so both always return the same thing. */
export default async function myCrew(event: H3Event): Promise<MyCrewDto[]> {
  const principal = await authorize(event, crewAccess.permissions.read)
  return crewMyEntries(event, Number(principal.user.id))
}
