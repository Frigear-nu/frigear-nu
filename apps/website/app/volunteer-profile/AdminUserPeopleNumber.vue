<script setup lang="ts">
import { z } from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'
import type { AdminUserDto } from '@frigear-nu/users'
import { PEOPLE_NUMBER_MAX_LENGTH, volunteerProfileApi } from '#shared/volunteer-profile'

// A user's people number on the admin user page (`admin.users.overview.aside`, `modules/volunteer-profile.ts`): staff
// with `users:update` change it; saving reloads the user.
const props = defineProps<{ user: AdminUserDto & { can?: { update?: boolean } } }>()
const emit = defineEmits<{ refresh: [] }>()
const t = useModuleT('volunteerProfile.peopleNumber')

const stored = computed(() => props.user.peopleNumber ?? '')
const canUpdate = computed(() => !!props.user.can?.update)
const schema = z.object({
  // The server's rule (`peopleNumberField`): at most 64 characters; empty clears it.
  peopleNumber: z.string().trim().max(PEOPLE_NUMBER_MAX_LENGTH, t('tooLong', 'Use at most {max} characters.', { max: PEOPLE_NUMBER_MAX_LENGTH })),
})
type Schema = z.output<typeof schema>
const state = reactive<Schema>({ peopleNumber: stored.value })
watch(stored, (value) => {
  state.peopleNumber = value
})
const dirty = computed(() => state.peopleNumber.trim() !== stored.value)

const action = useAction()
async function save(event: FormSubmitEvent<Schema>) {
  const saved = await action.run(
    () => $fetch(volunteerProfileApi.adminUser(props.user.id), { method: 'PATCH', body: { peopleNumber: event.data.peopleNumber || null } }).then(() => true),
    { success: t('adminSaved', 'Saved the People-ID of {name}', { name: props.user.name }), error: t('saveFailed', 'Could not save the People-ID.') },
  )
  if (saved) emit('refresh')
}
</script>

<template>
  <SectionCard
    :title="t('title', 'People-ID')"
    :description="t('adminDescription', 'Their id in an external system, such as a volunteer system. Leave it empty to remove it.')"
  >
    <UForm
      id="admin-user-people-number"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-2"
      @submit="save"
    >
      <UFormField
        name="peopleNumber"
        :label="t('label', 'People-ID')"
      >
        <UInput
          v-model="state.peopleNumber"
          autocomplete="off"
          class="w-full"
          :disabled="!canUpdate"
        />
      </UFormField>
    </UForm>
    <template #footer>
      <div class="flex justify-end">
        <TooltipButton
          type="submit"
          form="admin-user-people-number"
          :kbds="['meta', 'enter']"
          :loading="action.busy.value"
          :disabled="!dirty || !canUpdate"
          :label="t('save', 'Save People-ID')"
        />
      </div>
    </template>
  </SectionCard>
</template>
