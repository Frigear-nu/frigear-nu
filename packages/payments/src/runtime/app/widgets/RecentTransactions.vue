<script setup lang="ts">
import type { RecentPaymentsDto } from '../../../types'
import { paymentsApi } from '../../utils'
import { statusColor, useFormat, useLazyFetch, useLocaleLink, useModuleT, useRuntimeConfig } from '#imports'

defineOptions({ name: 'PaymentsRecentTransactions' })

const props = withDefaults(defineProps<{
  // Id of the payments tab in the `admin.users` area, selected through `?tab=` on the admin user page.
  tabId?: string
  // On the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
  framed?: boolean
}>(), { tabId: 'payments' })

// List card for the `admin.dashboard.side` area: the latest settled or failed payments. Each row deep links to the
// user's Payments tab. No "view all" link: there is no list of every payment to go to. Paid is the usual case, so only
// the others (failed, refunded) carry a badge.
const t = useModuleT('payments.admin')
const status = useModuleT('payments.status')
const format = useFormat()
const { localize } = useLocaleLink()
const usersPage = useRuntimeConfig().public.users?.pages?.admin
const usersPath = usersPage ? localize(usersPage.replace(/\/+$/, '')) : undefined
const { data, status: fetchStatus } = useLazyFetch<RecentPaymentsDto>(paymentsApi.admin.recent, { key: 'admin-payments-recent' })

// A date this year without the year ("Dec 3"); older ones in full.
const shortDate = (value: string | Date) => format.date(value, new Date(value).getFullYear() === new Date().getFullYear() ? { dateStyle: undefined, month: 'short', day: 'numeric' } : {})
const userTo = (id: number) => usersPath ? { path: `${usersPath}/${id}`, query: { tab: props.tabId } } : undefined
</script>

<template>
  <ListCard
    :title="props.framed ? undefined : t('recent', 'Recent transactions')"
    :loading="fetchStatus === 'pending' && !data"
    :is-empty="!data?.items.length"
    :empty="t('empty', 'No payments yet')"
  >
    <li
      v-for="payment in data?.items.slice(0, 6)"
      :key="payment.id"
      class="flex items-center justify-between gap-3"
    >
      <div class="min-w-0">
        <NuxtLink
          v-if="userTo(payment.userId)"
          :to="userTo(payment.userId)"
          class="text-highlighted block truncate font-medium hover:underline"
        >
          {{ payment.userName ?? payment.description ?? t('defaultDescription', 'Payment') }}
        </NuxtLink>
        <span
          v-else
          class="text-highlighted block truncate font-medium"
        >{{ payment.userName ?? payment.description ?? t('defaultDescription', 'Payment') }}</span>
        <p class="text-muted truncate text-xs">
          {{ shortDate(payment.paidAt ?? payment.createdAt) }}<template v-if="payment.description && payment.userName">
            · {{ payment.description }}
          </template>
        </p>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <UBadge
          v-if="payment.status !== 'paid'"
          size="sm"
          variant="subtle"
          :color="statusColor(payment.status, { partially_refunded: 'warning' })"
          :label="status(payment.status, payment.status)"
        />
        <span class="text-highlighted font-medium tabular-nums">{{ format.money(payment.amount, payment.currency) }}</span>
      </div>
    </li>
  </ListCard>
</template>
