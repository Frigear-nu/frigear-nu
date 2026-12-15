<script setup lang="ts">
import { z } from 'zod'
import type { ShiftAssigneeDto } from '../../../types'
import { shiftsApi } from '../../utils/api'
import { $fetch, reactive, useAction, useFetch, useModuleT } from '#imports'

const props = defineProps<{ assignee: ShiftAssigneeDto }>()
const emit = defineEmits<{ close: [saved: boolean] }>()
const t = useModuleT('shifts.note')
const { busy, run } = useAction()
const url = shiftsApi.assignmentNote(props.assignee.id)
const { data, error } = await useFetch<{ userId: number, note: string }>(url, { getCachedData: () => undefined })
const state = reactive({ note: data.value?.note ?? '' })
const schema = z.object({ note: z.string().trim().max(2000) })
const name = props.assignee.person.name ?? `#${props.assignee.userId}`

async function save() {
  const result = await run(() => $fetch<{ note: string }>(url, { method: 'PUT', body: { userId: props.assignee.userId, note: state.note } }), {
    success: t('saved', 'Saved the assignment note for {name}', { name }),
    error: t('failed', 'Could not save the assignment note'),
  })
  if (result) emit('close', true)
}
</script>

<template>
  <FormSlideover
    form-id="assignment-note"
    :title="t('title', 'Assignment note for {name}', { name })"
    :submit-label="t('save', 'Save assignment note')"
    :loading="busy"
    :disabled="!!error || data?.userId !== assignee.userId"
    @close="emit('close', false)"
  >
    <UAlert
      v-if="error || data?.userId !== assignee.userId"
      color="error"
      :title="t('loadError', 'Could not load the note for this assignment')"
    />
    <UForm
      v-else
      id="assignment-note"
      :state="state"
      :schema="schema"
      @submit="save"
    >
      <UFormField
        name="note"
        :label="t('label', 'Private assignment note')"
        :description="t('hint', 'Record the reason for an absence or any agreed compensation. Only team leads and staff can read it.')"
      >
        <UTextarea
          v-model="state.note"
          :maxlength="2000"
          class="w-full"
        />
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
