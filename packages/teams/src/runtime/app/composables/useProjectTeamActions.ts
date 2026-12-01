import type { DropdownMenuItem } from '@nuxt/ui'
import type { MaybeRefOrGetter } from 'vue'
import ProjectTeamSlideover from '../components/ProjectTeamSlideover.vue'
import type { StaffProject, StaffProjectTeam } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import { $fetch, navigateTo, toValue, useAction, useConfirmDialog, useModuleT, useOverlay, useTeamLinks, useTeamsTranslate } from '#imports'

/**
 * What staff can do with the teams working on `project`: `add` (a slideover: a team and a note), `edit` (the note),
 * `remove` (confirms first) and `menu(link)`: Open team | Edit note | Remove team from project. `exclude` are the team ids
 * the add form leaves out (the teams linked already).
 */
export function useProjectTeamActions(project: MaybeRefOrGetter<StaffProject>, exclude: MaybeRefOrGetter<string[]> = []) {
  const t = useModuleT('teams')
  const tr = useTeamsTranslate()
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const links = useTeamLinks()
  const { run } = useAction()

  const open = (link?: StaffProjectTeam) =>
    overlay.create(ProjectTeamSlideover, {
      destroyOnClose: true,
      props: { project: toValue(project), link, exclude: toValue(exclude) },
    }).open() as Promise<StaffProjectTeam | false>

  /** Opens the add form. Resolves with the new link, or `false` when cancelled. */
  const add = () => open()
  /** Opens the note form. Resolves with the saved link, or `false` when cancelled. */
  const edit = (link: StaffProjectTeam) => open(link)

  async function remove(link: StaffProjectTeam): Promise<boolean> {
    const name = tr(link.team.name)
    const target = tr(link.project.name)
    const confirmed = await confirm({
      title: t('projects.admin.removeTeamTitle', 'Remove {name} from the project?', { name }),
      description: t('projects.admin.removeTeamDescription', '{name} is no longer listed on {project}, and {project} no longer on the team\'s page. The team and its members stay.', { name, project: target }),
      confirmText: t('projects.admin.removeTeamAction', 'Remove team from project'),
      destructive: true,
    })
    if (!confirmed) return false
    const done = await run(
      () => $fetch(teamsApi.admin.projectTeam(link.projectId, link.id), { method: 'DELETE' }).then(() => true),
      { success: t('projects.admin.teamRemoved', 'Removed {name} from the project', { name }), error: t('projects.admin.removeTeamFailed', 'Could not remove the team from the project') },
    )
    return done === true
  }

  function menu(link: StaffProjectTeam, options: { onChanged?: () => unknown } = {}): DropdownMenuItem[][] {
    return [
      [
        {
          label: t('projects.admin.openTeam', 'Open team'),
          icon: 'i-lucide-arrow-up-right',
          onSelect: () => navigateTo(links.adminTeam(link.teamId)),
        },
        {
          label: t('projects.admin.editTeamNote', 'Edit note'),
          icon: 'i-lucide-pencil',
          onSelect: async () => {
            if (await edit(link)) await options.onChanged?.()
          },
        },
      ],
      [{
        label: t('projects.admin.removeTeamAction', 'Remove team from project'),
        icon: 'i-lucide-trash-2',
        color: 'error',
        onSelect: async () => {
          if (await remove(link)) await options.onChanged?.()
        },
      }],
    ]
  }

  return { add, edit, remove, menu }
}
