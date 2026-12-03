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

const trend = computed(() => {
  if (!data.value) return undefined
  const { direction, delta, percent } = formsTrend(data.value.submissions, data.value.previous)
  return {
    color: direction === 'up' ? 'success' as const : direction === 'down' ? 'warning' as const : 'neutral' as const,
    icon: direction === 'up' ? 'i-lucide-trending-up' : direction === 'down' ? 'i-lucide-trending-down' : 'i-lucide-minus',
    label: percent === null ? `${delta > 0 ? '+' : ''}${delta}` : `${percent > 0 ? '+' : ''}${percent}%`,
    tooltip: t('admin.summary.trend', '{previous} in the {days} days before', { previous: data.value.previous, days: data.value.days }),
  }
})
const hint = computed(() => {
  const busiest = data.value?.forms[0]
  if (busiest) return t('admin.summary.busiest', 'Most on {name}', { name: busiest.name })
  return data.value ? t('admin.summary.none', 'No new submissions') : undefined
})
</script>

<template>
  <StatCard
    :label="framed ? undefined : t('admin.summary.title', 'Submissions, 7 days')"
    icon="i-lucide-inbox"
    :value="data?.submissions"
    :hint="hint"
    :to="adminPage ? localize(adminPage) : undefined"
    :loading="(status === 'pending' || status === 'idle') && !data"
    :empty="t('admin.summary.error', 'Could not load the submissions.')"
  >
    <template
      v-if="data"
      #default
    >
      <span>{{ data.submissions }}</span>
      <UTooltip
        v-if="trend"
        :text="trend.tooltip"
      >
        <UBadge
          :color="trend.color"
          variant="subtle"
          size="sm"
          :icon="trend.icon"
          :label="trend.label"
          :aria-label="`${trend.label}, ${trend.tooltip}`"
        />
      </UTooltip>
    </template>
  </StatCard>
</template>
