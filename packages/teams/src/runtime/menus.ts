import { defineMenuItem, defineMenuSource, extendMenuItem } from '@frigear-nu/menu/utils'
import { useRuntimeConfig } from '#imports'
import { teamsAccess } from './access'

// Only registered when `@frigear-nu/menu` is installed (see `module.ts`).
export default defineMenuSource(() => {
  const config = useRuntimeConfig().public.teams as { pages?: { admin?: string, adminProjects?: string } } | undefined

  // The staff entries of the admin sidebar (`@frigear-nu/admin`); the pages and API check `teams:manage` themselves.
  if (config?.pages?.admin) {
    extendMenuItem('admin.nav', defineMenuItem({
      id: 'teams-admin',
      label: 'Teams',
      labelKey: 'teams.menu.admin.label',
      description: 'Teams, their members and role mapping rules.',
      descriptionKey: 'teams.menu.admin.description',
      icon: 'i-lucide-users-round',
      to: config.pages.admin,
      permission: teamsAccess.permissions.manage,
      order: 26,
    }))
  }
  if (config?.pages?.adminProjects) {
    extendMenuItem('admin.nav', defineMenuItem({
      id: 'teams-projects-admin',
      label: 'Projects',
      labelKey: 'teams.menu.projects.label',
      description: 'Projects, their leads and the teams working on them.',
      descriptionKey: 'teams.menu.projects.description',
      icon: 'i-lucide-folder-kanban',
      to: config.pages.adminProjects,
      permission: teamsAccess.permissions.manage,
      order: 27,
    }))
  }
})
