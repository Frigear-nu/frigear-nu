/**
 * The area a path belongs to: the area whose path is the path itself or a parent of it, the longest one when several
 * match (`/account/profile` belongs to `/account`, not to `/`). Both sides are expected without a locale prefix.
 */
export function matchArea<T extends { to: string }>(areas: T[], path: string): T | undefined {
  const contains = (to: string) => path === to || (to !== '/' && path.startsWith(`${to.replace(/\/$/, '')}/`))
  return areas
    .filter(area => contains(area.to))
    .sort((a, b) => b.to.length - a.to.length)[0]
}
