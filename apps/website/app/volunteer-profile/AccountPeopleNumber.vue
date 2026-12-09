<script setup lang="ts">
import { z } from 'zod'
import type { FormSubmitEvent } from '@nuxt/ui'
import { PEOPLE_NUMBER_MAX_LENGTH, volunteerProfileApi } from '#shared/volunteer-profile'

// The signed-in user's people number, on their profile page (`account.profile`, `modules/volunteer-profile.ts`). The
// session carries the stored user, so the number is read from it like the rest of the profile.
defineProps<{ user?: unknown }>()
const t = useModuleT('volunteerProfile.peopleNumber')
const session = useUserSession()

const stored = computed(() => {
  const value = (session.user.value as Record<string, unknown> | null)?.peopleNumber
  return typeof value === 'string' ? value : ''
})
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
  await action.run(async () => {
    await $fetch(volunteerProfileApi.account, { method: 'PATCH', body: { peopleNumber: event.data.peopleNumber || null } })
    await session.fetch()
  }, { success: t('saved', 'People-ID saved'), error: t('saveFailed', 'Could not save your People-ID.') })
}
</script>

<template>
  <SectionCard
    :title="t('title', 'People-ID')"
    :description="t('description', 'Your number in the volunteer system we use, if you have one. Only staff who need it can see it.')"
  >
    <UForm
      id="account-people-number"
      :schema="schema"
      :state="state"
      class="flex flex-col divide-y divide-default"
      @submit="save"
    >
      <FormRow
        name="peopleNumber"
        :label="t('label', 'People-ID')"
      >
        <UInput
          v-model="state.peopleNumber"
          autocomplete="off"
          class="w-full"
        />
      </FormRow>
    </UForm>
    <template #footer>
      <div class="flex justify-end">
        <TooltipButton
          type="submit"
          form="account-people-number"
          :kbds="['meta', 'enter']"
          :loading="action.busy.value"
          :disabled="!dirty"
          :label="t('save', 'Save People-ID')"
        />
      </div>
    </template>
  </SectionCard>
</template>
