import type { DropdownMenuItem } from '@nuxt/ui'
import type { MaybeRefOrGetter } from 'vue'
import ProjectMemberSlideover from '../components/ProjectMemberSlideover.vue'
import type { StaffProject, StaffProjectMember } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import { $fetch, toValue, useAction, useConfirmDialog, useModuleT, useOverlay, useTeamsTranslate } from '#imports'

/**
 * What staff can do with the leads and members of `project`: `add` (a slideover with a person search and the role),
 * `edit` (the role and the public visibility), `remove` (confirms first) and `menu(member)`: Edit | Remove.
 */
export function useProjectMemberActions(project: MaybeRefOrGetter<StaffProject>) {
  const t = useModuleT('teams')
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const { run } = useAction()
  const tr = useTeamsTranslate()

  const open = (member?: StaffProjectMember) =>
    overlay.create(ProjectMemberSlideover, { destroyOnClose: true, props: { project: toValue(project), member } }).open() as Promise<StaffProjectMember | false>

  /** Opens the add form. Resolves with the new member, or `false`. */
  const add = () => open()
  /** Opens the edit form. Resolves with the saved member, or `false`. */
  const edit = (member: StaffProjectMember) => open(member)

  async function remove(member: StaffProjectMember): Promise<boolean> {
    const name = member.name ?? `#${member.userId}`
    const confirmed = await confirm({
      title: t('projects.admin.removeMemberTitle', 'Remove {name}?', { name }),
      description: t('projects.admin.removeMemberDescription', '{name} is no longer on {project}. Their teams and their roles there stay.', { name, project: tr(toValue(project).name) }),
      confirmText: t('projects.admin.removeMemberAction', 'Remove from project'),
      destructive: true,
    })
    if (!confirmed) return false
    const done = await run(
      () => $fetch(teamsApi.admin.projectMember(toValue(project).id, member.id), { method: 'DELETE' }).then(() => true),
      { success: t('projects.admin.memberRemoved', 'Removed {name}', { name }), error: t('projects.admin.removeMemberFailed', 'Could not remove the person from the project') },
    )
    return done === true
  }

  function menu(member: StaffProjectMember, options: { onChanged?: () => unknown } = {}): DropdownMenuItem[][] {
    return [
      [{
        label: t('projects.admin.editMember', 'Edit role'),
        icon: 'i-lucide-user-cog',
        onSelect: async () => {
          if (await edit(member)) await options.onChanged?.()
        },
      }],
      [{
        label: t('projects.admin.removeMemberAction', 'Remove from project'),
        icon: 'i-lucide-trash-2',
        color: 'error',
        onSelect: async () => {
          if (await remove(member)) await options.onChanged?.()
        },
      }],
    ]
  }

  return { add, edit, remove, menu }
}
