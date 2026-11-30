<script setup lang="ts">
import { usersApi } from '../../utils/api'
import { useLazyFetch, useLocaleLink, useModuleT, useRuntimeConfig } from '#imports'

defineOptions({ name: 'UsersNewUsersStat' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// Stat card for the `admin.dashboard.top` area: sign-ups of the last 30 days, with the total as context.
const t = useModuleT('users')
const { localize } = useLocaleLink()
const adminPage = useRuntimeConfig().public.users?.pages?.admin
const { data: stats, status } = useLazyFetch<{ total: number, newUsers: number, days: number }>(usersApi.admin.stats, { key: 'admin-users-stats' })
</script>

<template>
  <StatCard
    :label="framed ? undefined : t('admin.stats.newUsers', 'New users')"
    icon="i-lucide-user-plus"
    :value="stats?.newUsers"
    :hint="stats ? t('admin.stats.ofTotal', '{total} users in total', { total: stats.total }) : undefined"
    :to="adminPage ? localize(adminPage) : undefined"
    :loading="status === 'pending' && !stats"
  />
</template>
