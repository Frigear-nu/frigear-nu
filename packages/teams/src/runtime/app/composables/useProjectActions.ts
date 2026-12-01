import type { DropdownMenuItem } from '@nuxt/ui'
import ProjectFormSlideover from '../components/ProjectFormSlideover.vue'
import type { StaffProject } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import type { TeamOwner } from '../../../types'
import { $fetch, navigateTo, useAction, useConfirmDialog, useModuleT, useOverlay, useTeamLinks, useTeamsTranslate } from '#imports'

export type ProjectMenuOptions = {
  /** Runs after the project was deleted (refresh a list, leave the project page). */
  onRemoved?: () => unknown
  /** Runs after the project was edited. */
  onChanged?: () => unknown
  /** Leave out "Open", e.g. on the project's own page. Defaults to `true`. */
  open?: boolean
}

/**
 * What staff can do with a project, shared by the list and the project page: `create` (a slideover, optionally for a
 * fixed `owner`; navigates to the new project unless `navigate: false`), `edit`, `remove` (confirms first) and
 * `menu(project)`: Open | Edit | Delete.
 */
export function useProjectActions() {
  const t = useModuleT('teams')
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const { run } = useAction()
  const links = useTeamLinks()
  const tr = useTeamsTranslate()

  /** Opens the create form. Resolves with the new project, or `false` when cancelled. */
  async function create(options: { owner?: TeamOwner, navigate?: boolean } = {}): Promise<StaffProject | false> {
    const created = await overlay.create(ProjectFormSlideover, { destroyOnClose: true, props: { project: undefined, owner: options.owner } }).open() as StaffProject | false
    if (!created) return false
    if (options.navigate !== false) await navigateTo(links.adminProject(created.id))
    return created
  }

  /** Opens the edit form. Resolves with the saved project, or `false` when cancelled. */
  async function edit(project: StaffProject): Promise<StaffProject | false> {
    return await overlay.create(ProjectFormSlideover, { destroyOnClose: true, props: { project } }).open() as StaffProject | false
  }

  async function remove(project: StaffProject): Promise<boolean> {
    const name = tr(project.name)
    const confirmed = await confirm({
      title: t('projects.admin.deleteTitle', 'Delete {name}?', { name }),
      description: t('projects.admin.deleteDescription', 'Its {members} leads and members are removed from it, and its {teams} teams are no longer linked to it. The teams and their members stay.', { members: project.memberCount, teams: project.teamCount }),
      confirmText: t('projects.admin.deleteAction', 'Delete project'),
      destructive: true,
    })
    if (!confirmed) return false
    const done = await run(
      // 204: resolves with no body, so map success to `true` (`run` resolves `undefined` on failure).
      () => $fetch(teamsApi.admin.project(project.id), { method: 'DELETE' }).then(() => true),
      { success: t('projects.admin.deleted', 'Deleted {name}', { name }), error: t('projects.admin.deleteFailed', 'Could not delete the project') },
    )
    return done === true
  }

  function menu(project: StaffProject, options: ProjectMenuOptions = {}): DropdownMenuItem[][] {
    const main: DropdownMenuItem[] = options.open === false
      ? []
      : [{ label: t('projects.admin.open', 'Open'), icon: 'i-lucide-arrow-right', to: links.adminProject(project.id) }]
    const edits: DropdownMenuItem[] = [{
      label: t('projects.admin.edit', 'Edit'),
      icon: 'i-lucide-pencil',
      onSelect: async () => {
        if (await edit(project)) await options.onChanged?.()
      },
    }]
    const destructive: DropdownMenuItem[] = [{
      label: t('projects.admin.deleteAction', 'Delete project'),
      icon: 'i-lucide-trash-2',
      color: 'error',
      onSelect: async () => {
        if (await remove(project)) await options.onRemoved?.()
      },
    }]
    return [main, edits, destructive].filter(group => group.length)
  }

  return { create, edit, remove, menu }
}
