<script setup lang="ts">
import { usersApi } from '../../utils/api'
import { usersTrend } from '../../utils/trend'
import type { UsersAdminStatsDto } from '../../../types'
import { computed, useLazyFetch, useLocaleLink, useModuleT, useRuntimeConfig } from '#imports'

defineOptions({ name: 'UsersNewUsersStat' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// Stat card for the `admin.dashboard.top` area: sign-ups of the last 30 days, the trend against the 30 days before,
// and the total as context.
const t = useModuleT('users')
const { localize } = useLocaleLink()
const adminPage = useRuntimeConfig().public.users?.pages?.admin
const { data: stats, status } = useLazyFetch<UsersAdminStatsDto>(usersApi.admin.stats, { key: 'admin-users-stats' })

const trend = computed(() => {
  if (!stats.value || stats.value.previous === undefined) return undefined
  const { direction, delta, percent } = usersTrend(stats.value.newUsers, stats.value.previous)
  return {
    color: direction === 'up' ? 'success' as const : direction === 'down' ? 'warning' as const : 'neutral' as const,
    icon: direction === 'up' ? 'i-lucide-trending-up' : direction === 'down' ? 'i-lucide-trending-down' : 'i-lucide-minus',
    label: percent === null ? `${delta > 0 ? '+' : ''}${delta}` : `${percent > 0 ? '+' : ''}${percent}%`,
    tooltip: t('admin.stats.trend', '{previous} in the {days} days before', { previous: stats.value.previous, days: stats.value.days }),
  }
})
</script>

<template>
  <StatCard
    :label="framed ? undefined : t('admin.stats.newUsers', 'New users')"
    icon="i-lucide-user-plus"
    :value="stats?.newUsers"
    :hint="stats ? t('admin.stats.ofTotal', '{total} users in total', { total: stats.total }) : undefined"
    :to="adminPage ? localize(adminPage) : undefined"
    :loading="status === 'pending' && !stats"
    :empty="t('admin.newUsers.error', 'Could not load the new users.')"
  >
    <template
      v-if="stats"
      #default
    >
      <span>{{ stats.newUsers }}</span>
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
          data-users-trend
        />
      </UTooltip>
    </template>
  </StatCard>
</template>
