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

// The change against the 30 days before, as StatCard's `delta`: a percentage, or the plain difference without a base.
const trend = computed(() => {
  if (!stats.value || stats.value.previous === undefined) return undefined
  const { direction, delta, percent } = usersTrend(stats.value.newUsers, stats.value.previous)
  return {
    trend: direction === 'flat' ? 'neutral' as const : direction,
    delta: percent === null ? `${delta > 0 ? '+' : ''}${delta}` : `${percent > 0 ? '+' : ''}${percent}%`,
  }
})
const hint = computed(() => {
  if (!stats.value) return undefined
  const total = t('admin.stats.ofTotal', '{total} users in total', { total: stats.value.total })
  if (stats.value.previous === undefined) return total
  return `${t('admin.stats.trend', '{previous} in the {days} days before', { previous: stats.value.previous, days: stats.value.days })} · ${total}`
})
</script>

<template>
  <StatCard
    :label="framed ? undefined : t('admin.stats.newUsers', 'New users')"
    icon="i-lucide-user-plus"
    :value="stats?.newUsers"
    :hint="hint"
    :delta="trend?.delta"
    :trend="trend?.trend"
    :to="adminPage ? localize(adminPage) : undefined"
    :loading="status === 'pending' && !stats"
    :empty="t('admin.newUsers.error', 'Could not load the new users.')"
  />
</template>
