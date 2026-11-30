import type { DropdownMenuItem } from '@nuxt/ui'
import type { MaybeRefOrGetter } from 'vue'
import TeamContributionSlideover from '../components/TeamContributionSlideover.vue'
import type { StaffTeam, StaffTeamContribution } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import { $fetch, navigateTo, toValue, useAction, useConfirmDialog, useModuleT, useOverlay, useTeamLinks, useTeamsTranslate } from '#imports'

/**
 * What staff can do with the teams working on a team (a project, say): `add` (a slideover: a team and a note), `edit`
 * (the note), `remove` (confirms first) and `menu(contribution)`: Open team | Edit note | Remove team. `exclude` are
 * the ids the add form leaves out of its team select (the teams linked already).
 */
export function useTeamContributionActions(project: MaybeRefOrGetter<StaffTeam>, exclude: MaybeRefOrGetter<string[]> = []) {
  const t = useModuleT('teams')
  const tr = useTeamsTranslate()
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const links = useTeamLinks()
  const { run } = useAction()

  const open = (contribution?: StaffTeamContribution) =>
    overlay.create(TeamContributionSlideover, {
      destroyOnClose: true,
      props: { project: toValue(project), contribution, exclude: toValue(exclude) },
    }).open() as Promise<StaffTeamContribution | false>

  /** Opens the add form. Resolves with the new link, or `false` when cancelled. */
  const add = () => open()
  /** Opens the note form. Resolves with the saved link, or `false` when cancelled. */
  const edit = (contribution: StaffTeamContribution) => open(contribution)

  async function remove(contribution: StaffTeamContribution): Promise<boolean> {
    const name = tr(contribution.team.name)
    const target = tr(contribution.project.name)
    const confirmed = await confirm({
      title: t('admin.removeContributionTitle', 'Remove {name}?', { name }),
      description: t('admin.removeContributionDescription', '{name} is no longer listed on {target}, and {target} no longer on {name}. Both teams and their members stay.', { name, target }),
      confirmText: t('admin.removeContributionAction', 'Remove team'),
      destructive: true,
    })
    if (!confirmed) return false
    const done = await run(
      () => $fetch(teamsApi.admin.contribution(contribution.projectTeamId, contribution.id), { method: 'DELETE' }).then(() => true),
      { success: t('admin.contributionRemoved', 'Removed {name}', { name }), error: t('admin.removeContributionFailed', 'Could not remove the team') },
    )
    return done === true
  }

  function menu(contribution: StaffTeamContribution, options: { onChanged?: () => unknown } = {}): DropdownMenuItem[][] {
    return [
      [
        {
          label: t('admin.openTeam', 'Open team'),
          icon: 'i-lucide-arrow-up-right',
          onSelect: () => navigateTo(links.adminTeam(contribution.teamId)),
        },
        {
          label: t('admin.editContributionNote', 'Edit note'),
          icon: 'i-lucide-pencil',
          onSelect: async () => {
            if (await edit(contribution)) await options.onChanged?.()
          },
        },
      ],
      [{
        label: t('admin.removeContributionAction', 'Remove team'),
        icon: 'i-lucide-trash-2',
        color: 'error',
        onSelect: async () => {
          if (await remove(contribution)) await options.onChanged?.()
        },
      }],
    ]
  }

  return { add, edit, remove, menu }
}
