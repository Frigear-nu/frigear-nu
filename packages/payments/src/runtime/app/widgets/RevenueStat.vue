<script setup lang="ts">
import type { RecentPaymentsDto } from '../../../types'
import { paymentsApi } from '../../utils'
import { computed, useFormat, useLazyFetch, useModuleT } from '#imports'

defineOptions({ name: 'PaymentsRevenueStat' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// Stat card for the `admin.dashboard.top` area: what was paid in the last 30 days (the busiest currency), with the
// number of payments and, when there are others, how many more currencies were paid in.
const t = useModuleT('payments.admin')
const format = useFormat()
const { data, status } = useLazyFetch<RecentPaymentsDto>(paymentsApi.admin.recent, { key: 'admin-payments-recent' })
const main = computed(() => data.value?.revenue[0])
const hint = computed(() => {
  if (!main.value || !data.value) return undefined
  const count = t('payments', '{count} payments', { count: main.value.count })
  const others = data.value.revenue.length - 1
  return others > 0 ? `${count} · ${t('otherCurrencies', others === 1 ? '+{count} other currency' : '+{count} other currencies', { count: others })}` : count
})
</script>

<template>
  <StatCard
    :label="framed ? undefined : t('revenue', 'Revenue, 30 days')"
    icon="i-lucide-circle-dollar-sign"
    :value="main ? format.money(main.amount, main.currency) : undefined"
    :hint="hint"
    :loading="(status === 'pending' || status === 'idle') && !data"
    :empty="status === 'error' ? t('loadFailed', 'The payments could not be loaded') : t('noRevenue', 'No payments yet')"
  />
</template>
