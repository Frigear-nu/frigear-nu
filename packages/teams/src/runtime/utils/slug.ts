// The URL name of a team's public page (`/teams/<slug>`). Pure, so the app, the server and tests share it.

/** Lower case letters and digits, words joined by single dashes. */
export const TEAM_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Slugs that would clash with a route of the teams or projects API (`/api/teams/me`, `/api/teams/public`,
 * `/api/teams/images`, `/api/projects/public`, `/api/projects/images`) or read as an action in a URL. Projects use the
 * same rules.
 */
export const RESERVED_TEAM_SLUGS = ['me', 'public', 'images', 'new', 'edit', 'admin', 'api'] as const

export function isReservedTeamSlug(slug: string): boolean {
  return (RESERVED_TEAM_SLUGS as readonly string[]).includes(slug)
}

const TRANSLITERATIONS: Record<string, string> = { æ: 'ae', ø: 'oe', å: 'aa', ß: 'ss', œ: 'oe', ð: 'd', þ: 'th', ł: 'l', đ: 'd' }

/**
 * A URL name suggested from a name: Danish letters spelled out (`Æblefest` -> `aeblefest`, `Øl-bar` -> `oel-bar`),
 * accents dropped (`Crème` -> `creme`), anything else between words a dash.
 */
export const slugifyTeamName = (value: string) => value.toLowerCase()
  .replace(/[æøåßœðþłđ]/g, letter => TRANSLITERATIONS[letter] ?? letter)
  .normalize('NFKD')
  .replace(/\p{M}/gu, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 128)
  .replace(/-+$/g, '')

/** The file name of an uploaded team image: `image-<random suffix>.<png|jpg|webp>`, new for every upload. */
export const TEAM_IMAGE_FILE_PATTERN = /^image-[0-9a-f]{4,64}\.(?:png|jpg|webp)$/

/** The file name of an image uploaded into a project's page body (`content-<random>.<ext>`), next to its image. */
export const PROJECT_CONTENT_IMAGE_FILE_PATTERN = /^content-[0-9a-f]{4,64}\.(?:png|jpg|webp)$/
