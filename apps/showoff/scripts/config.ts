/** Shared settings of the seed and record scripts. Every person here is invented. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** Saved logins (`<role>.json`) and the seed's record ids, for the recorder. Gitignored. */
export const AUTH_DIR = resolve(import.meta.dirname, '../.auth')
const IDS = resolve(AUTH_DIR, 'ids.json')

/** Record ids the seed saved (operation, team, shift, pass), filled into scene paths as `{name}`. */
export const readIds = (): Record<string, string> => (existsSync(IDS) ? JSON.parse(readFileSync(IDS, 'utf8')) : {})
export const writeIds = (ids: Record<string, string>) => writeFileSync(IDS, JSON.stringify(ids, null, 2))

export const BASE_URL = process.env.SHOWOFF_BASE_URL ?? 'http://localhost:3045'

// Local throwaway demo accounts only; never a real password.
export const PASSWORD = 'showoff-demo-password'

export const ADMIN = { name: 'Alex Admin', email: 'admin@showoff.test' }
export const VOLUNTEER = { name: 'Ida Nørgaard', email: 'ida@showoff.test' }

/** Registered but not in the crew, so the application can be filled in on camera. */
export const APPLICANT = { name: 'Sara Lind', email: 'sara@showoff.test' }

export const VOLUNTEERS = [
  VOLUNTEER,
  { name: 'Mads Kjær', email: 'mads@showoff.test' },
  { name: 'Freja Lund', email: 'freja@showoff.test' },
  { name: 'Oliver Dahl', email: 'oliver@showoff.test' },
  { name: 'Clara Vinter', email: 'clara@showoff.test' },
  { name: 'Noah Berg', email: 'noah@showoff.test' },
  { name: 'Alma Skov', email: 'alma@showoff.test' },
  { name: 'Victor Holm', email: 'victor@showoff.test' },
  { name: 'Ella Juhl', email: 'ella@showoff.test' },
  { name: 'Lucas Frost', email: 'lucas@showoff.test' },
  { name: 'Agnes Bay', email: 'agnes@showoff.test' },
  { name: 'William Riis', email: 'william@showoff.test' },
  { name: 'Karla Møller', email: 'karla@showoff.test' },
  APPLICANT,
]
