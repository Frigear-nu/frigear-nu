<script setup lang="ts">
import type { RecentPaymentsDto } from '../../../types'
import { paymentsApi } from '../../utils'
import { computed, useFormat, useLazyFetch, useModuleT } from '#imports'

defineOptions({ name: 'PaymentsRevenueStat' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// Stat card for the `admin.dashboard.top` area: what was paid in the last 30 days (the busiest currency).
const t = useModuleT('payments.admin')
const format = useFormat()
const { data, status } = useLazyFetch<RecentPaymentsDto>(paymentsApi.admin.recent, { key: 'admin-payments-recent' })
const main = computed(() => data.value?.revenue[0])
</script>

<template>
  <StatCard
    :label="framed ? undefined : t('revenue', 'Revenue, 30 days')"
    icon="i-lucide-circle-dollar-sign"
    :value="main ? format.money(main.amount, main.currency) : undefined"
    :hint="main ? t('transactions', '{count} transactions', { count: main.count }) : undefined"
    :loading="status === 'pending' && !data"
    :empty="t('noRevenue', 'No payments yet')"
  />
</template>
