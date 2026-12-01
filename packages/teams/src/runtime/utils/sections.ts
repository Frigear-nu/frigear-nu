// Public sections: each team kind is listed in one section of the public pages (`/teams`, `/crews`, ...), chosen by
// its ladder's `section` (the `teams` section when it has none). Pure, so the module, the server, the app and tests share it.
import type { ProjectPublicPages, TeamLadder, TeamPublicSection, TeamSection } from '../../types'
import { TEAM_SLUG_PATTERN } from './slug'

/** The section of every kind whose ladder names none. */
export const DEFAULT_TEAM_SECTION: Readonly<TeamSection> = Object.freeze({
  path: 'teams',
  label: { en: 'Teams', da: 'Hold' },
  itemLabel: { en: 'Team', da: 'Hold' },
})

/**
 * Section paths a host app or another module uses for itself, and `projects` (the project pages of this module): a
 * section there would shadow it, so it fails the build.
 */
export const RESERVED_TEAM_SECTION_PATHS = [
  'api', 'admin', 'account', 'dashboard', 'auth', 'oauth', 'login', 'logout', 'register', 'forms', 'operations', 'me',
  'public', 'images', 'new', 'edit', 'projects',
] as const

/** The section of a kind's ladder; the default `teams` section without one (or for a kind the option does not know). */
export function teamSectionOf(ladder: Pick<TeamLadder, 'section'> | undefined): TeamSection {
  return ladder?.section ?? DEFAULT_TEAM_SECTION
}

/** The section path of a kind, by the ladders of the module option. */
export function teamSectionPathOf(ladders: Readonly<Record<string, Pick<TeamLadder, 'section'>>>, kind: string): string {
  return teamSectionOf(ladders[kind]).path
}

/** The problems of a section (empty when valid): a slug-like path that no host route or module uses, and a label. */
export function teamSectionIssues(section: TeamSection): string[] {
  const issues: string[] = []
  if (!TEAM_SLUG_PATTERN.test(section.path)) issues.push(`The section path "${section.path}" must be lowercase letters, numbers and dashes.`)
  if ((RESERVED_TEAM_SECTION_PATHS as readonly string[]).includes(section.path)) issues.push(`The section path "${section.path}" is reserved.`)
  if (!section.label || (typeof section.label === 'object' && !Object.keys(section.label).length)) issues.push(`The section "${section.path}" needs a label.`)
  return issues
}

/**
 * Every distinct section of the ladders, the default `teams` section first (it holds every kind without one), then by
 * first appearance. Two kinds naming the same path share a section; the first one's labels win.
 */
export function teamSections(ladders: Readonly<Record<string, Pick<TeamLadder, 'section'>>>): TeamSection[] {
  const sections = new Map<string, TeamSection>([[DEFAULT_TEAM_SECTION.path, DEFAULT_TEAM_SECTION]])
  for (const ladder of Object.values(ladders)) {
    const section = teamSectionOf(ladder)
    if (!sections.has(section.path)) sections.set(section.path, section)
  }
  return [...sections.values()]
}

/** The route names of a section's pages, so a page finds its section from the route it is rendered for. */
export const teamSectionListRouteName = (path: string) => `teams-section-${path}`
export const teamSectionTeamRouteName = (path: string) => `teams-section-${path}-team`

/** The path of the public project pages, next to the sections. */
export const PROJECTS_PUBLIC_PATH = 'projects'

/** The route names of the public project pages. */
export const PROJECTS_LIST_ROUTE_NAME = 'teams-projects'
export const PROJECTS_PROJECT_ROUTE_NAME = 'teams-project'

/**
 * The public project pages: `setting` is `settings.pages.public` (`true`: at `/projects`, a string: under that prefix,
 * `false`: no pages).
 */
export function projectPublicPages(setting: string | boolean | undefined): ProjectPublicPages | null {
  if (setting === false) return null
  const prefix = typeof setting === 'string' ? setting.replace(/\/+$/, '') : ''
  return { list: `${prefix}/${PROJECTS_PUBLIC_PATH}`, project: `${prefix}/${PROJECTS_PUBLIC_PATH}/:slug` }
}

/**
 * The public sections with their page paths: `setting` is `settings.pages.public` (`true`: each section at `/<path>`,
 * a string: under that prefix, `false`: no pages).
 */
export function teamPublicSections(ladders: Readonly<Record<string, Pick<TeamLadder, 'section'>>>, setting: string | boolean | undefined): TeamPublicSection[] {
  if (setting === false) return []
  const prefix = typeof setting === 'string' ? setting.replace(/\/+$/, '') : ''
  return teamSections(ladders).map(section => ({
    ...section,
    list: `${prefix}/${section.path}`,
    team: `${prefix}/${section.path}/:slug`,
  }))
}
