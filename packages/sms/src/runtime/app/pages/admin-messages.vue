<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { SmsMessageDto, SmsMessagesPageDto } from '../../../types'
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
  filters: { direction: 'out', status: 'all', source: 'all' },
})
// `all` is no filter: left out of the request.
const requestQuery = computed(() => Object.fromEntries(Object.entries(query.value as Record<string, unknown>).filter(([key, value]) => !['status', 'source'].includes(key) || value !== 'all')))
const { data, status, error, refresh } = await useFetch<SmsMessagesPageDto>(smsApi.admin.messages, { key: SMS_KEYS.messages, query: requestQuery })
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
// The module that sent a message, readable: the known ones translated, else `messages.sources.<module>` (a host's own
// key), else the module's name.
const knownSources = computed<Record<string, string>>(() => ({
  'sms': t('messages.sources.sms', 'SMS admin'),
  'sms-broadcast': t('messages.sources.smsBroadcast', 'Group send'),
  'inbox': t('messages.sources.inbox', 'Inbox'),
  'notify': t('messages.sources.notify', 'Notifications'),
  'shifts': t('messages.sources.shifts', 'Shifts'),
  'crew': t('messages.sources.crew', 'Crew'),
  'help-center': t('messages.sources.helpCenter', 'Help center'),
  'campaigns': t('messages.sources.campaigns', 'Campaigns'),
  'users': t('messages.sources.users', 'Users'),
  'auth': t('messages.sources.auth', 'Sign-in'),
}))
const sourceLabel = (source: string | null) => !source
  ? t('messages.sources.unknown', 'Unknown')
  : knownSources.value[source] ?? t(`messages.sources.${source}`, source)
const sourceItems = computed(() => [
  { label: t('messages.allSources', 'Every module'), value: 'all' },
  ...(data.value?.sources ?? []).map(value => ({ label: sourceLabel(value), value })),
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

// One fact per column. Sent: From (our number), To, Text, Sent by, Status, When. Received: From, To (our number), Text,
// Status, When.
const columns = computed<TableColumn<SmsMessageDto>[]>(() => [
  { id: 'from', header: t('messages.from', 'From') },
  { id: 'to', header: t('messages.to', 'To') },
  { accessorKey: 'body', header: t('messages.text', 'Text') },
  ...(filters.direction === 'in' ? [] : [{ id: 'sentBy', header: t('messages.sentBy', 'Sent by') }]),
  { id: 'status', header: t('messages.statusHeader', 'Status') },
  { id: 'cost', header: t('messages.cost', 'Provider price') },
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
          :kbds="['meta', 'enter']"
          shortcut-level="page"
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
        <USelect
          v-if="filters.direction === 'out'"
          v-model="filters.source"
          :items="sourceItems"
          :aria-label="t('messages.sentBy', 'Sent by')"
          class="w-44"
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
          <template #from-cell="{ row }">
            <span
              v-if="row.original.from"
              class="whitespace-nowrap text-sm"
            >{{ row.original.from }}</span>
            <span
              v-else
              class="text-sm text-muted"
            >{{ t('messages.notPicked', 'no number yet') }}</span>
          </template>
          <template #to-cell="{ row }">
            <span class="whitespace-nowrap text-sm">{{ row.original.to }}</span>
          </template>
          <template #body-cell="{ row }">
            <span class="line-clamp-2 max-w-md whitespace-normal text-sm">{{ row.original.body }}</span>
          </template>
          <template #sentBy-cell="{ row }">
            <!-- The module only; its notification topic, when it has one, in a tooltip. -->
            <UTooltip
              v-if="row.original.topic"
              :text="t('messages.topic', 'Topic: {topic}', { topic: row.original.topic })"
            >
              <span class="text-sm">{{ sourceLabel(row.original.source) }}</span>
            </UTooltip>
            <span
              v-else
              class="text-sm"
            >{{ sourceLabel(row.original.source) }}</span>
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
          <template #cost-cell="{ row }">
            <span v-if="row.original.price && row.original.currency">{{ row.original.price }} {{ row.original.currency }}</span>
            <span v-else>—</span>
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
