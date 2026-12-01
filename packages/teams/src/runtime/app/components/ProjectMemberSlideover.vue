<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { z } from 'zod'
import type { StaffProject, StaffProjectMember } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import type { ProjectMemberRole } from '../../../types'
import type { UserPickerOption } from '@frigear-nu/users/api'
import { $fetch, computed, reactive, ref, useAction, useModuleT, useTeamsTranslate } from '#imports'

defineOptions({ name: 'ProjectMemberSlideover' })

// Adds a project lead or member (the shared `UserPicker` of `@frigear-nu/users` on the teams lookup), or changes the
// role and public visibility of one (`member`). Opened by `useProjectMemberActions()`; closes with the saved member, or
// `false`. Staff listing someone on the public page is recorded as set by staff.
const props = defineProps<{ project: StaffProject, member?: StaffProjectMember }>()
const emit = defineEmits<{ close: [saved: StaffProjectMember | false] }>()

const t = useModuleT('teams')
const tr = useTeamsTranslate()
const { busy, run } = useAction()

const roleOptions = computed(() => [
  { label: t('projects.roles.lead', 'Project lead'), description: t('projects.roles.leadHelp', 'Leads the project and is its contact.'), value: 'lead' },
  { label: t('projects.roles.member', 'Project member'), description: t('projects.roles.memberHelp', 'Works on the project itself, not through a team.'), value: 'member' },
])

// The person picked (or created) in the picker, for the toast.
const picked = ref<UserPickerOption | null>(null)

const schema = z.object({
  userId: z.number({ error: t('projects.admin.userRequired', 'Choose a person.') }).int().positive(),
  role: z.enum(['lead', 'member']),
  showPublicly: z.boolean(),
})
type State = { userId: number | undefined, role: ProjectMemberRole, showPublicly: boolean }
const state = reactive<State>({ userId: props.member?.userId, role: props.member?.role ?? 'member', showPublicly: props.member?.showPublicly ?? false })

async function save(event: FormSubmitEvent<z.output<typeof schema>>) {
  const { userId, role, showPublicly } = event.data
  const name = props.member?.name ?? (picked.value?.id === userId ? (picked.value.name || picked.value.email) : null) ?? `#${userId}`
  const patch = { role, ...(showPublicly !== (props.member?.showPublicly ?? false) ? { showPublicly } : {}) }
  const saved = await run(
    () => props.member
      ? $fetch<StaffProjectMember>(teamsApi.admin.projectMember(props.project.id, props.member.id), { method: 'PATCH', body: patch })
      : $fetch<StaffProjectMember>(teamsApi.admin.projectMembers(props.project.id), { method: 'POST', body: { userId, role } }),
    { success: props.member
      ? t('projects.admin.memberSaved', 'Saved {name}', { name })
      : t('projects.admin.memberAdded', 'Added {name} to {project}', { name, project: tr(props.project.name) }) },
  )
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    form-id="project-member-form"
    :title="member ? t('projects.admin.editMemberTitle', 'Edit {name}', { name: member.name ?? '' }) : t('projects.admin.addMember', 'Add project lead or member')"
    :submit-label="member ? t('projects.admin.saveMember', 'Save') : t('projects.admin.addMemberAction', 'Add to project')"
    :loading="busy"
    @close="emit('close', false)"
  >
    <UForm
      id="project-member-form"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        v-if="!member"
        name="userId"
        :label="t('projects.admin.person', 'Person')"
        :description="t('projects.admin.personHelp', 'Search by name or email.')"
        required
      >
        <UserPicker
          v-model="state.userId"
          :endpoint="teamsApi.admin.users"
          :placeholder="t('projects.admin.searchPeople', 'Search people')"
          @picked="(user: UserPickerOption) => picked = user"
        />
      </UFormField>
      <UFormField
        name="role"
        :label="t('projects.admin.role', 'Role')"
        required
      >
        <USelect
          v-model="state.role"
          :items="roleOptions"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="member"
        name="showPublicly"
        :description="t('projects.admin.showPubliclyStaffHelp', 'People usually decide this themselves. Changing it here is recorded as set by you.')"
      >
        <USwitch
          v-model="state.showPublicly"
          :label="t('projects.admin.showPublicly', 'Show on the project\'s public page')"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
