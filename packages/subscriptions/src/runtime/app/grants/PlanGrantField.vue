<script setup lang="ts">
import { computed, useModuleT, useRuntimeConfig } from '#imports'
import type { PlanGrant, PublicPlan } from '../../../types'

defineOptions({ name: 'PlanGrantField' })

// The field of the `plan` grant kind in `<GrantsEditor>`: any membership, or a membership on one of the chosen plans.
// The plans come from the public runtime config, so the field needs no request and no permission.

defineProps<{ disabled?: boolean }>()
const model = defineModel<PlanGrant>({ required: true })
const t = useModuleT('subscriptions')
const tp = useModuleT('subscriptions.catalog')

type Scope = 'any' | 'plans'
const scope = computed<Scope>(() => model.value.plans === '*' ? 'any' : 'plans')
const scopeItems = computed(() => [
  { label: t('grants.anyPlan', 'Any membership'), value: 'any' },
  { label: t('grants.somePlans', 'Specific plans'), value: 'plans' },
])

const chosen = computed(() => model.value.plans === '*' ? [] : model.value.plans)
const plans = computed<PublicPlan[]>(() =>
  [...(useRuntimeConfig().public.subscriptions?.plans ?? [])].sort((a, b) => a.rank - b.rank))
// Labels as the membership pages show them (`subscriptions.catalog.<key>.label`). A stored plan key the config no longer
// knows stays listed, so it can be seen and removed.
const planItems = computed(() => {
  const known = plans.value.map(plan => ({ label: tp(`${plan.key}.label`, plan.label || plan.key), value: plan.key }))
  const unknown = chosen.value.filter(key => !known.some(item => item.value === key)).map(key => ({ label: key, value: key }))
  return [...known, ...unknown]
})

const setScope = (value: Scope) => {
  if (value === scope.value) return
  model.value = { kind: 'plan', plans: value === 'any' ? '*' : [] }
}
const setPlans = (value: string[] | undefined) => {
  model.value = { kind: 'plan', plans: [...(value ?? [])] }
}
</script>

<template>
  <div class="flex flex-col gap-2 sm:flex-row">
    <USelect
      :model-value="scope"
      :items="scopeItems"
      value-key="value"
      class="w-full sm:w-48"
      :disabled="disabled"
      :aria-label="t('grants.scope', 'Membership')"
      @update:model-value="(value: string) => setScope(value as Scope)"
    />
    <USelectMenu
      v-if="scope === 'plans'"
      :model-value="chosen"
      :items="planItems"
      value-key="value"
      multiple
      class="w-full"
      :disabled="disabled"
      :placeholder="t('grants.choosePlans', 'Choose plans')"
      :search-input="{ placeholder: t('planSelect.search', 'Search plans') }"
      @update:model-value="(value: string[]) => setPlans(value)"
    />
  </div>
</template>
