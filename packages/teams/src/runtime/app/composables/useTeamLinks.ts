import { createTeamLinks } from '../../utils/links'
import { useLocaleLink, useRuntimeConfig } from '#imports'

/**
 * Locale-aware links to the teams and projects pages (the admin lists, optionally filtered, a team's or a project's page,
 * and the public pages). Always use these instead of building the path by hand: they keep the locale prefix and follow
 * `teams.settings.pages`.
 */
export function useTeamLinks() {
  const { localize } = useLocaleLink()
  const config = useRuntimeConfig().public.teams
  return createTeamLinks(config?.pages, localize, config?.sections ?? [], config?.projects ?? null)
}
