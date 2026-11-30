<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Page } from '@frigear-nu/module-kit/server'
import type { SmsMessageDto } from '../../../types'
import { authApi } from '@frigear-nu/auth/api'
import { smsApi } from '../../utils/api'
import { SMS_KEYS } from '../composables/useSmsAdmin'
import SmsAdminHeading from '../components/SmsAdminHeading.vue'
import { computed, errorMessage, tableUi, useFetch, useFormat, useModuleT, useSmsBroadcastActions, useTableQuery } from '#imports'

defineOptions({ name: 'SmsAdminMessagesPage' })

const t = useModuleT('sms')
const format = useFormat()
const broadcast = useSmsBroadcastActions()
// Display only: the route checks `sms:broadcast` again.
const { data: access } = await useFetch<{ permissions?: string[] }>(authApi.me.access, { key: 'sms:access', default: () => ({ permissions: [] }), onResponseError: () => {} })
const canBroadcast = computed(() => !!access.value?.permissions?.includes('sms:broadcast'))
const { page, pageSize, search, filters, query, filtered, reset } = useTableQuery({
  sort: { id: 'createdAt', desc: true },
  filters: { direction: 'out', status: 'all' },
})
const requestQuery = computed(() => {
  const { status, ...rest } = query.value as Record<string, unknown>
  return status === 'all' ? rest : { ...rest, status }
})
const { data, status, error, refresh } = await useFetch<Page<SmsMessageDto>>(smsApi.admin.messages, { key: SMS_KEYS.messages, query: requestQuery })
const rows = computed(() => data.value?.items ?? [])
const total = computed(() => data.value?.total ?? 0)
const loading = computed(() => status.value === 'pending' && !data.value)
const forbidden = computed(() => error.value?.statusCode === 401 || error.value?.statusCode === 403)
const failed = computed(() => !!error.value && !forbidden.value && !data.value)

const directionItems = computed(() => [
  { label: t('messages.sent', 'Sent'), value: 'out', icon: 'i-lucide-send' },
  { label: t('messages.received', 'Received'), value: 'in', icon: 'i-lucide-inbox' },
])
const statusItems = computed(() => [
  { label: t('messages.allStatuses', 'Every status'), value: 'all' },
  ...['queued', 'claimed', 'sent', 'delivered', 'failed'].map(value => ({ label: statusLabel(value), value })),
])
function statusLabel(value: string) {
  return ({
    queued: t('messages.status.queued', 'Queued'),
    claimed: t('messages.status.claimed', 'On the phone'),
    sent: t('messages.status.sent', 'Sent'),
    delivered: t('messages.status.delivered', 'Delivered'),
    failed: t('messages.status.failed', 'Failed'),
  } as Record<string, string>)[value] ?? value
}

const columns = computed<TableColumn<SmsMessageDto>[]>(() => [
  { id: 'who', header: filters.direction === 'in' ? t('messages.from', 'From') : t('messages.to', 'To') },
  { accessorKey: 'body', header: t('messages.text', 'Text') },
  { id: 'status', header: t('messages.statusHeader', 'Status') },
  { id: 'when', header: t('messages.when', 'When') },
])
</script>

<template>
  <div class="flex flex-col gap-4">
    <SmsAdminHeading>
      <template
        v-if="canBroadcast"
        #actions
      >
        <TooltipButton
          icon="i-lucide-send"
          :label="t('broadcast.send', 'Send SMS')"
          :tooltip="t('broadcast.sendHint', 'Send one text to roles, teams or operations')"
          @click="broadcast.send()"
        />
      </template>
    </SmsAdminHeading>

    <UEmpty
      v-if="forbidden"
      icon="i-lucide-lock"
      :title="t('admin.forbiddenTitle', 'You are not allowed to see the SMS settings')"
      :description="t('admin.forbiddenDescription', 'Ask an administrator for access.')"
    />
    <UEmpty
      v-else-if="failed"
      icon="i-lucide-circle-alert"
      :title="t('messages.loadFailed', 'The messages could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="[{ label: t('admin.tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />
    <template v-else>
      <PageToolbar>
        <UInput
          v-model="search"
          class="w-full max-w-sm"
          icon="i-lucide-search"
          :loading="status === 'pending'"
          :placeholder="t('messages.search', 'Search number or text...')"
        />
        <USelect
          v-model="filters.direction"
          :items="directionItems"
          :aria-label="t('messages.direction', 'Direction')"
          class="w-36"
        />
        <USelect
          v-if="filters.direction === 'out'"
          v-model="filters.status"
          :items="statusItems"
          :aria-label="t('messages.statusHeader', 'Status')"
          class="w-40"
        />
        <UButton
          v-if="filtered"
          variant="ghost"
          color="neutral"
          icon="i-lucide-x"
          :label="t('messages.clearFilters', 'Clear filters')"
          @click="reset"
        />
      </PageToolbar>
      <TableCard
        :loading="loading"
        :refreshing="status === 'pending' && !!data"
      >
        <UTable
          :data="rows"
          :columns="columns"
          :ui="tableUi()"
        >
          <template #who-cell="{ row }">
            <TableIdentity
              :title="row.original.direction === 'in' ? row.original.from : row.original.to"
              :description="row.original.direction === 'in' ? t('messages.toNumber', 'To {number}', { number: row.original.to }) : (row.original.from ? t('messages.fromNumber', 'From {number}', { number: row.original.from }) : (row.original.source ?? undefined))"
              :avatar="{ icon: row.original.direction === 'in' ? 'i-lucide-inbox' : 'i-lucide-send' }"
            />
          </template>
          <template #body-cell="{ row }">
            <span class="line-clamp-2 max-w-md whitespace-normal text-sm">{{ row.original.body }}</span>
          </template>
          <template #status-cell="{ row }">
            <StatusBadge
              v-if="row.original.direction === 'out'"
              :status="row.original.status"
              :label="statusLabel(row.original.status)"
              :colors="{ queued: 'neutral', claimed: 'info', sent: 'info', delivered: 'success', failed: 'error' }"
            />
            <StatusBadge
              v-else
              status="received"
              :label="t('messages.received', 'Received')"
              :colors="{ received: 'success' }"
            />
            <span
              v-if="row.original.direction === 'out' && row.original.error"
              class="mt-1 block max-w-48 truncate text-xs text-muted"
            >{{ row.original.error }}</span>
          </template>
          <template #when-cell="{ row }">
            <span class="text-sm text-muted">{{ format.dateTime(row.original.direction === 'in' ? row.original.receivedAt : row.original.createdAt) }}</span>
          </template>
          <template #empty>
            <UEmpty
              v-if="filtered"
              variant="naked"
              icon="i-lucide-search"
              :title="t('messages.noMatches', 'No messages match')"
              :actions="[{ label: t('messages.clearFilters', 'Clear filters'), color: 'neutral', variant: 'outline', onClick: reset }]"
            />
            <UEmpty
              v-else
              variant="naked"
              icon="i-lucide-messages-square"
              :title="t('messages.emptyTitle', 'No messages yet')"
              :description="t('messages.emptyDescription', 'Every text sent or received through any provider shows up here.')"
              :actions="canBroadcast ? [{ label: t('broadcast.send', 'Send SMS'), icon: 'i-lucide-send', onClick: () => broadcast.send() }] : []"
            />
          </template>
        </UTable>
        <template #footer>
          <TablePagination
            v-model:page="page"
            v-model:page-size="pageSize"
            :total="total"
          />
        </template>
      </TableCard>
    </template>
  </div>
</template>
