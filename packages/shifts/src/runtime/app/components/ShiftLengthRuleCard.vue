<script setup lang="ts">
import { shiftsApi } from '../../utils/api'
import { shiftLengthRuleSchema, type ShiftLengthRule } from '../../utils/length-rule'
import { $fetch, reactive, useAction, useFetch, useModuleT } from '#imports'

const props = defineProps<{ operationId: string }>()
const t = useModuleT('shifts.length')
const url = shiftsApi.admin.lengthRule(props.operationId)
const { data, error } = await useFetch<ShiftLengthRule>(url)
const state = reactive<ShiftLengthRule>({
  minShiftMinutes: data.value?.minShiftMinutes ?? null,
  maxShiftMinutes: data.value?.maxShiftMinutes ?? null,
})
const { run, busy } = useAction()
async function save() {
  const saved = await run(() => $fetch<ShiftLengthRule>(url, { method: 'PUT', body: state }), {
    success: t('saved', 'Saved the operation’s shift length rule'),
    error: t('failed', 'Could not save the shift length rule'),
  })
  if (saved) data.value = saved
}
</script>

<template>
  <SectionCard
    :title="t('title', 'Shift length')"
    :description="t('hint', 'New, copied and rescheduled shifts must meet these limits across all teams of this operation. Leave a limit empty to allow any duration.')"
  >
    <UAlert
      v-if="error"
      color="error"
      :title="t('loadError', 'Could not load the shift length rule')"
    />
    <UForm
      v-else
      :state="state"
      :schema="shiftLengthRuleSchema"
      @submit="save"
    >
      <div class="divide-y divide-default">
        <FormRow
          :label="t('min', 'Minimum shift length (minutes)')"
          name="minShiftMinutes"
        >
          <UInputNumber
            :model-value="state.minShiftMinutes ?? undefined"
            :min="1"
            @update:model-value="state.minShiftMinutes = Number.isFinite($event) ? $event : null"
          />
        </FormRow>
        <FormRow
          :label="t('max', 'Maximum shift length (minutes)')"
          name="maxShiftMinutes"
        >
          <UInputNumber
            :model-value="state.maxShiftMinutes ?? undefined"
            :min="1"
            @update:model-value="state.maxShiftMinutes = Number.isFinite($event) ? $event : null"
          />
        </FormRow>
      </div>
      <TooltipButton
        type="submit"
        :kbds="['meta', 'enter']"
        :label="t('save', 'Save shift length rule')"
        :loading="busy"
        :tooltip="t('saveHint', 'Apply these limits to future schedule changes.')"
      />
    </UForm>
  </SectionCard>
</template>
