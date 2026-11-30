import type { TeamPublicSection } from '../../types'
import { DEFAULT_TEAM_SECTION } from './sections'

/** The configured page paths (`public.teams.pages`), the team page with an `:id` param. */
export type TeamPages = { admin?: string, adminTeam?: string }

/**
 * Builds every link to a teams page. All of them go through `localize` (the active locale's prefix, see `useLocaleLink`
 * of `@frigear-nu/ui`). `query` is appended to the list link (an owner filter).
 */
export function createTeamLinks(pages: TeamPages | undefined, localize: (path: string) => string, sections: readonly TeamPublicSection[] = []) {
  const sectionOf = (path: string | null | undefined) => sections.find(section => section.path === (path || DEFAULT_TEAM_SECTION.path))
  return {
    admin: (query?: Record<string, string>) => {
      const path = localize(pages?.admin || '/admin/teams')
      const search = query ? new URLSearchParams(query).toString() : ''
      return search ? `${path}?${search}` : path
    },
    adminTeam: (id: string) => localize((pages?.adminTeam || '/admin/teams/:id').replace(':id', encodeURIComponent(id))),
    /** A section's public list (the `teams` section by default); `undefined` when the public pages are off. */
    publicList: (section?: string | null) => {
      const found = sectionOf(section)
      return found ? localize(found.list) : undefined
    },
    /** A public team page in its section (`section` from the DTO); `undefined` when the public pages are off. */
    publicTeam: (section: string | null | undefined, slug: string) => {
      const found = sectionOf(section)
      return found ? localize(found.team.replace(':slug', encodeURIComponent(slug))) : undefined
    },
  }
}
