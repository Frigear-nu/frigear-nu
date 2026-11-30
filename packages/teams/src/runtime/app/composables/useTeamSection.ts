import type { TeamPublicSection } from '../../../types'
import { DEFAULT_TEAM_SECTION, teamSectionListRouteName, teamSectionTeamRouteName } from '../../utils/sections'
import { computed, useRoute, useRuntimeConfig, useTeamsTranslate } from '#imports'

/**
 * The public section the current page is rendered for (found from the route name the module gave it), with its labels
 * in the reader's language: `label` ("Projects"), `item` ("Project") and their lower-case forms for running text.
 */
export function useTeamSection() {
  const route = useRoute()
  const tr = useTeamsTranslate()
  const sections = (useRuntimeConfig().public.teams?.sections ?? []) as TeamPublicSection[]
  const section = computed<TeamPublicSection>(() => {
    const name = String(route.name ?? '')
    return sections.find(item => name === teamSectionListRouteName(item.path) || name === teamSectionTeamRouteName(item.path))
      ?? sections.find(item => item.path === DEFAULT_TEAM_SECTION.path)
      ?? { ...DEFAULT_TEAM_SECTION, list: `/${DEFAULT_TEAM_SECTION.path}`, team: `/${DEFAULT_TEAM_SECTION.path}/:slug` }
  })
  const label = computed(() => tr(section.value.label) || section.value.path)
  const item = computed(() => tr(section.value.itemLabel ?? section.value.label) || label.value)
  return {
    section,
    label,
    item,
    labelLower: computed(() => label.value.toLocaleLowerCase()),
    itemLower: computed(() => item.value.toLocaleLowerCase()),
  }
}
