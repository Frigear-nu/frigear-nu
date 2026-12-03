<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { SmsDeviceDto } from '../../../types'
import { useSmsDevices, useSmsNumbers } from '../composables/useSmsAdmin'
import SmsAdminHeading from '../components/SmsAdminHeading.vue'
import { computed, errorMessage, tableUi, useFormat, useModuleT, useSmsDeviceActions } from '#imports'

defineOptions({ name: 'SmsAdminPhonesPage' })

const t = useModuleT('sms')
const format = useFormat()
const [{ items, loading, forbidden, error, data, refresh }, { items: numbers }] = await Promise.all([useSmsDevices(), useSmsNumbers()])
const actions = useSmsDeviceActions()
const failed = computed(() => !!error.value && !forbidden.value && !data.value?.length)

const statusOf = (device: SmsDeviceDto) => device.revokedAt ? 'revoked' : !device.paired ? 'pending' : device.online ? 'online' : 'offline'
const statusLabel = (status: string) => ({
  revoked: t('phones.status.revoked', 'Signed out'),
  pending: t('phones.status.pending', 'Not paired'),
  online: t('phones.status.online', 'Online'),
  offline: t('phones.status.offline', 'Offline'),
}[status] ?? status)
const linesOf = (device: SmsDeviceDto) => numbers.value.filter(number => number.deviceId === device.id)

const columns = computed<TableColumn<SmsDeviceDto>[]>(() => [
  { accessorKey: 'name', header: t('phones.phone', 'Phone') },
  { id: 'status', header: t('phones.statusHeader', 'Status') },
  { id: 'channels', header: t('phones.channelsHeader', 'Does') },
  { id: 'lines', header: t('phones.lines', 'Lines') },
  { id: 'actions', header: '', meta: { class: { th: 'w-0', td: 'w-0' } } },
])
</script>

<template>
  <div class="flex flex-col gap-4">
    <SmsAdminHeading>
      <template
        v-if="!forbidden"
        #actions
      >
        <TooltipButton
          :kbds="['meta', 'enter']"
          shortcut-level="page"
          icon="i-lucide-plus"
          :label="t('phones.new', 'Add phone')"
          :tooltip="t('phones.newHint', 'Add a shared phone and pair it with the Sysgear app')"
          @click="actions.create()"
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
      :title="t('phones.loadFailed', 'The phones could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="[{ label: t('admin.tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />
    <TableCard
      v-else
      :loading="loading"
    >
      <UTable
        :data="items"
        :columns="columns"
        :ui="tableUi()"
        @select="(_event, row) => actions.edit(row.original)"
      >
        <template #name-cell="{ row }">
          <TableIdentity
            :title="row.original.name"
            :description="row.original.lastSeenAt ? t('phones.lastSeen', 'Seen {when}', { when: format.dateTime(row.original.lastSeenAt) }) : (row.original.operationId ?? undefined)"
            :avatar="{ icon: row.original.platform === 'ios' ? 'i-lucide-tablet-smartphone' : 'i-lucide-smartphone' }"
          />
        </template>
        <template #status-cell="{ row }">
          <StatusBadge
            :status="statusOf(row.original)"
            :label="statusLabel(statusOf(row.original))"
            :colors="{ online: 'success', offline: 'warning', revoked: 'error' }"
          />
        </template>
        <template #channels-cell="{ row }">
          <div class="flex flex-wrap gap-1">
            <UBadge
              v-if="row.original.channels.notifySms"
              color="neutral"
              variant="subtle"
              size="sm"
              icon="i-lucide-send"
              :label="t('phones.channels.notifySms', 'Sends notifications')"
            />
            <UBadge
              v-if="row.original.channels.inboxSms"
              color="neutral"
              variant="subtle"
              size="sm"
              icon="i-lucide-inbox"
              :label="t('phones.channels.inboxSms', 'Two-way inbox')"
            />
            <UBadge
              v-if="row.original.channels.push"
              color="neutral"
              variant="subtle"
              size="sm"
              icon="i-lucide-bell"
              :label="t('phones.channels.push', 'Push to the phone')"
            />
          </div>
        </template>
        <template #lines-cell="{ row }">
          <span class="text-sm">{{ linesOf(row.original).map(line => line.number ?? line.label ?? '?').join(', ') || '–' }}</span>
        </template>
        <template #actions-cell="{ row }">
          <RowMenu
            :items="actions.menu(row.original)"
            :subject="row.original.name"
          />
        </template>
        <template #empty>
          <UEmpty
            variant="naked"
            icon="i-lucide-smartphone"
            :title="t('phones.emptyTitle', 'No phones yet')"
            :description="t('phones.emptyDescription', 'Add a shared phone, then scan its pairing code with the Sysgear app.')"
            :actions="[{ label: t('phones.new', 'Add phone'), icon: 'i-lucide-plus', onClick: () => actions.create() }]"
          />
        </template>
      </UTable>
    </TableCard>
  </div>
</template>
