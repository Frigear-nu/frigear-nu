<script setup lang="ts">
import type { FormsAdminSummaryDto } from '../../../types'
import { formsApi } from '../../utils/api'
import { formsTrend } from '../../utils/summary'
import { computed, useLazyFetch, useLocaleLink, useModuleT, useRuntimeConfig } from '#imports'

defineOptions({ name: 'FormsNewSubmissionsStat' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// Stat card for the `admin.dashboard.top` area: submissions of the last 7 days over the forms the admin manages, the
// trend against the 7 days before, and the busiest form.
const t = useModuleT('forms')
const { localize } = useLocaleLink()
const adminPage = useRuntimeConfig().public.forms?.pages?.admin
const { data, status } = useLazyFetch<FormsAdminSummaryDto>(formsApi.admin.summary, { key: 'admin-forms-summary' })

// The change against the 7 days before, as StatCard's `delta`: a percentage, or the plain difference without a base.
const trend = computed(() => {
  if (!data.value) return undefined
  const { direction, delta, percent } = formsTrend(data.value.submissions, data.value.previous)
  return {
    trend: direction === 'flat' ? 'neutral' as const : direction,
    delta: percent === null ? `${delta > 0 ? '+' : ''}${delta}` : `${percent > 0 ? '+' : ''}${percent}%`,
  }
})
const hint = computed(() => {
  if (!data.value) return undefined
  const before = t('admin.summary.trend', '{previous} in the {days} days before', { previous: data.value.previous, days: data.value.days })
  const busiest = data.value.forms[0]
  return busiest ? `${before} · ${t('admin.summary.busiest', 'Most on {name}', { name: busiest.name })}` : before
})
</script>

<template>
  <StatCard
    :label="framed ? undefined : t('admin.summary.title', 'Submissions, 7 days')"
    icon="i-lucide-inbox"
    :value="data?.submissions"
    :hint="hint"
    :delta="trend?.delta"
    :trend="trend?.trend"
    :to="adminPage ? localize(adminPage) : undefined"
    :loading="(status === 'pending' || status === 'idle') && !data"
    :empty="t('admin.summary.error', 'Could not load the submissions.')"
  />
</template>
