<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { z } from 'zod'
import type { StaffTeam, StaffTeamLadder, StaffTeamMember } from '../utils/admin-team'
import { teamRoleOptions } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import type { UserPickerOption } from '@frigear-nu/users/api'
import { $fetch, computed, reactive, ref, useAction, useModuleT, useTeamsTranslate } from '#imports'

defineOptions({ name: 'TeamMemberSlideover' })

// Adds a member to a team (the shared `UserPicker` of `@frigear-nu/users` on the teams lookup, which matches emails with
// `teams:pii`, and offers "Create user" with `users:create`; and a role of the kind's ladder), or changes the role of
// an explicit member (`member`). Opened by `useTeamMemberActions()`; closes with the saved member, or `false`.
// Assigning a role to a mapped member (`member.source === 'mapped'`) makes the membership explicit. For an explicit
// member, staff can also list them on the team's public page (or hide them); that is recorded as set by staff.
const props = defineProps<{ team: StaffTeam, ladders: StaffTeamLadder[], member?: StaffTeamMember }>()
const emit = defineEmits<{ close: [saved: StaffTeamMember | false] }>()

const t = useModuleT('teams')
const tr = useTeamsTranslate()
const { busy, run } = useAction()

const editing = computed(() => props.member?.source === 'explicit')
const roleOptions = computed(() => teamRoleOptions(props.ladders, props.team.kind, tr))

// The person picked (or created) in the picker, for the toast.
const picked = ref<UserPickerOption | null>(null)

const schema = z.object({
  userId: z.number({ error: t('admin.userRequired', 'Choose a person.') }).int().positive(),
  role: z.string().min(1, t('admin.roleRequired', 'Choose a role.')),
  showPublicly: z.boolean(),
})
type State = { userId: number | undefined, role: string, showPublicly: boolean }

const lowest = () => roleOptions.value.at(-1)?.value ?? ''
const state = reactive<State>({ userId: props.member?.userId, role: props.member?.role ?? lowest(), showPublicly: props.member?.showPublicly ?? false })

async function save(event: FormSubmitEvent<z.output<typeof schema>>) {
  const { userId, role, showPublicly } = event.data
  const patch = { role, ...(showPublicly !== (props.member?.showPublicly ?? false) ? { showPublicly } : {}) }
  const name = props.member?.name ?? (picked.value?.id === userId ? (picked.value.name || picked.value.email) : null) ?? `#${userId}`
  const saved = await run(
    () => editing.value
      ? $fetch<StaffTeamMember>(teamsApi.admin.member(props.team.id, userId), { method: 'PATCH', body: patch })
      : $fetch<StaffTeamMember>(teamsApi.admin.members(props.team.id), { method: 'POST', body: { userId, role } }),
    { success: editing.value
      ? t('admin.memberSaved', 'Saved {name}', { name })
      : t('admin.memberAdded', 'Added {name} to {team}', { name, team: tr(props.team.name) }) },
  )
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    form-id="team-member-form"
    :title="editing ? t('admin.editMemberTitle', 'Edit {name}', { name: member?.name ?? '' }) : member ? t('admin.changeRoleTitle', 'Change role of {name}', { name: member.name ?? '' }) : t('admin.addMember', 'Add member')"
    :description="member?.source === 'mapped' ? t('admin.mappedToExplicit', 'A mapping rule gives them their role now. Saving makes the membership explicit, so it no longer follows the rule.') : undefined"
    :submit-label="editing ? t('admin.saveMember', 'Save member') : t('admin.addMemberAction', 'Add member')"
    :loading="busy"
    @close="emit('close', false)"
  >
    <UForm
      id="team-member-form"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        v-if="!member"
        name="userId"
        :label="t('admin.person', 'Person')"
        :description="t('admin.personHelp', 'Search by name or email.')"
        required
      >
        <UserPicker
          v-model="state.userId"
          :endpoint="teamsApi.admin.users"
          :placeholder="t('admin.searchPeople', 'Search people')"
          @picked="(user: UserPickerOption) => picked = user"
        />
      </UFormField>
      <UFormField
        name="role"
        :label="t('admin.role', 'Role')"
        required
      >
        <USelect
          v-model="state.role"
          :items="roleOptions"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="editing"
        name="showPublicly"
        :description="t('admin.showPubliclyStaffHelp', 'Members usually decide this themselves. Changing it here is recorded as set by you.')"
      >
        <USwitch
          v-model="state.showPublicly"
          :label="t('admin.showPublicly', 'Show on the team\'s public page')"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
