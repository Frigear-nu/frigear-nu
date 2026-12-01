<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { operationsApi } from '../../utils/api'
import { OPERATION_WRISTBAND_SOURCE_LABELS, OPERATION_WRISTBAND_STATUS_LABELS } from '../../utils/wristbands'
import type { OperationWristbandDto, OperationWristbandStatus, UserOperationWristbandDto } from '../../../types'
import { computed, emptyCell, errorMessage, h, resolveComponent, tableUi, useFormat, useLazyFetch, useModuleT, useOperationLinks, useOperationWristbandActions, useOperationsTranslate } from '#imports'

defineOptions({ name: 'UsersAdminWristbands' })

// The "Wristbands" tab of the admin user page (`admin.users` of `@frigear-nu/users`): every band of the person across
// operations, newest first. Changes happen on the operation's own Wristbands tab, linked from each row.
const props = defineProps<{ user: { id: number } }>()

const t = useModuleT('operations')
const tr = useOperationsTranslate()
const format = useFormat()
const links = useOperationLinks()
const actions = useOperationWristbandActions()

const { data, status, error, refresh } = useLazyFetch<UserOperationWristbandDto[]>(
  () => operationsApi.admin.userWristbands(props.user.id),
  { key: () => `operations:user-wristbands:${props.user.id}`, default: () => [] },
)
const loading = computed(() => status.value === 'pending' && !data.value?.length)
const statusLabel = (value: OperationWristbandStatus) => t(`wristbands.statuses.${value}`, OPERATION_WRISTBAND_STATUS_LABELS[value])
const STATUS_COLORS = { active: 'success', lost: 'warning', revoked: 'neutral' } as const

const ULink = resolveComponent('ULink')
const StatusBadge = resolveComponent('StatusBadge')
const UBadge = resolveComponent('UBadge')

// The status badge, and under a band out of use who took it out and when.
function statusCell(band: OperationWristbandDto) {
  const badge = h(StatusBadge, { status: band.status, label: statusLabel(band.status), colors: STATUS_COLORS })
  const note = actions.revokedNote(band)
  return note ? h('div', { class: 'flex flex-col items-start gap-1' }, [badge, h('span', { 'class': 'text-muted text-xs whitespace-nowrap', 'data-wristband-revoked-by': '' }, note)]) : badge
}
const columns = computed<TableColumn<UserOperationWristbandDto>[]>(() => [
  {
    id: 'operation',
    header: t('wristbands.operation', 'Operation'),
    cell: ({ row }) => {
      const operation = row.original.operation
      if (!operation) return emptyCell()
      const to = links.adminOperation(operation.id)
      return to ? h(ULink, { to, class: 'text-highlighted font-medium hover:underline' }, () => tr(operation.name)) : h('span', {}, tr(operation.name))
    },
  },
  {
    id: 'number',
    header: t('wristbands.number', 'Wristband number'),
    cell: ({ row }) => h('div', { class: 'flex items-center gap-2' }, [
      h('span', { class: 'font-mono tabular-nums' }, row.original.number),
      row.original.source === 'self'
        ? h(UBadge, { color: 'info', variant: 'subtle', size: 'sm', icon: 'i-lucide-smartphone', label: t('wristbands.sources.self', OPERATION_WRISTBAND_SOURCE_LABELS.self) })
        : row.original.source === 'station'
          ? h(UBadge, { color: 'neutral', variant: 'subtle', size: 'sm', icon: 'i-lucide-scan-line', label: t('wristbands.sources.station', OPERATION_WRISTBAND_SOURCE_LABELS.station) })
          : null,
    ]),
  },
  { id: 'nfcUid', header: t('wristbands.nfcUid', 'NFC UID'), cell: ({ row }) => row.original.nfcUid ? h('span', { class: 'text-muted font-mono text-xs' }, row.original.nfcUid) : emptyCell() },
  { id: 'status', header: t('wristbands.status', 'Status'), cell: ({ row }) => statusCell(row.original) },
  { id: 'createdAt', header: t('wristbands.added', 'Added'), cell: ({ row }) => h('span', { class: 'text-muted whitespace-nowrap' }, format.dateTime(row.original.createdAt)) },
])
</script>

<template>
  <UEmpty
    v-if="error && !data?.length"
    icon="i-lucide-circle-alert"
    :title="t('wristbands.loadFailed', 'The wristbands could not be loaded')"
    :description="errorMessage(error, '')"
    :actions="[{ label: t('tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
  />
  <TableCard
    v-else
    :title="t('wristbands.title', 'Wristbands')"
    :loading="loading"
    :refreshing="status === 'pending' && !loading"
  >
    <UTable
      :data="data ?? []"
      :columns="columns"
      :ui="tableUi({ tr: '' })"
    >
      <template #empty>
        <UEmpty
          variant="naked"
          icon="i-lucide-ticket"
          :title="t('wristbands.userEmpty', 'No wristbands')"
          :description="t('wristbands.userEmptyDescription', 'Give this person a wristband on an operation\'s Wristbands tab.')"
        />
      </template>
    </UTable>
  </TableCard>
</template>
