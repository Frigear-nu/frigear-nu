/** How a count moved against the period before: the direction, the change and, when there is a base, the percentage. */
export type UsersTrend = {
  direction: 'up' | 'down' | 'flat'
  delta: number
  /** Rounded percentage change; `null` when the period before had none (no base to compare with). */
  percent: number | null
}

/** The trend of `current` against `previous`, for the sign-ups stat of the admin dashboard. */
export function usersTrend(current: number, previous: number): UsersTrend {
  const delta = current - previous
  const direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'
  return { direction, delta, percent: previous > 0 ? Math.round((delta / previous) * 100) : null }
}
