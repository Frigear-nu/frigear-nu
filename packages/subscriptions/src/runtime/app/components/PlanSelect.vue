<script setup lang="ts">
import { computed, useModuleT, useRuntimeConfig } from '#imports'
import type { PublicPlan } from '../../../types'

defineOptions({ name: 'PlanSelect' })

// A searchable select of the configured subscription plans, bound to a plan key (`v-model`, may be empty). The plans
// come from the public runtime config, so it needs no request and no permission; when no plan is configured, the plan
// key is typed in.

const props = defineProps<{ disabled?: boolean, placeholder?: string }>()
const model = defineModel<string>({ default: '' })
const t = useModuleT('subscriptions')
const tp = useModuleT('subscriptions.catalog')

const plans = computed<PublicPlan[]>(() =>
  [...(useRuntimeConfig().public.subscriptions?.plans ?? [])].sort((a, b) => a.rank - b.rank))
// Labels as the membership pages show them (`subscriptions.catalog.<key>.label`). A stored plan key the config does
// not know stays selectable.
const items = computed(() => {
  const known = plans.value.map(plan => ({ label: tp(`${plan.key}.label`, plan.label || plan.key), value: plan.key }))
  const current = model.value
  return current && !known.some(item => item.value === current) ? [...known, { label: current, value: current }] : known
})
</script>

<template>
  <USelectMenu
    v-if="plans.length"
    :model-value="model || undefined"
    :items="items"
    value-key="value"
    class="w-full"
    :disabled="props.disabled"
    :placeholder="props.placeholder ?? t('planSelect.placeholder', 'Choose a plan')"
    :search-input="{ placeholder: t('planSelect.search', 'Search plans') }"
    @update:model-value="(value: string) => model = value ?? ''"
  />
  <UInput
    v-else
    :model-value="model"
    class="w-full"
    :disabled="props.disabled"
    :placeholder="props.placeholder ?? t('planSelect.typed', 'Plan key, for example member')"
    @update:model-value="(value: string | number) => model = String(value).trim()"
  />
</template>
