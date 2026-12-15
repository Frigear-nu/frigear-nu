/** Shared settings of the seed and record scripts. Every person here is invented. */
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
