<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { userDisplayName } from '@frigear-nu/users/api'
import { operationsApi } from '../../utils/api'
import { OPERATION_WRISTBAND_SOURCES, OPERATION_WRISTBAND_SOURCE_LABELS, OPERATION_WRISTBAND_STATUSES, OPERATION_WRISTBAND_STATUS_LABELS } from '../../utils/wristbands'
import type { OperationWristbandDto, OperationWristbandSource, OperationWristbandStatus } from '../../../types'
import { computed, emptyCell, errorMessage, h, resolveComponent, tableUi, useFetch, useFormat, useModuleT, useOperationWristbandActions, useTableQuery, useTableSort } from '#imports'

defineOptions({ name: 'OperationsWristbandsTab' })

// The "Wristbands" tab of the staff operation page (`operation-wristbands:pii`): who wears which band, with a search
// over people (and a whole number or NFC UID: they are stored encrypted), status and source filters, "Add wristband",
// "Import wristbands" and a menu per band. Bands people added themselves carry a "Self-registered" badge; staff
// correct them with the same edit, replace and revoke actions.
const props = defineProps<{ operation: { id: string } }>()

const t = useModuleT('operations')
const format = useFormat()
const actions = useOperationWristbandActions()

const operationId = computed(() => props.operation.id)
const { page, pageSize, search, sort: sortState, query, filters, filtered, reset } = useTableQuery({
  sort: { id: 'createdAt', desc: true },
  filters: { wristbandStatus: 'all', wristbandSource: 'all' },
})
const { sorting, header } = useTableSort(null, sortState)
type WristbandPage = { items: OperationWristbandDto[], total: number, page: number, pageSize: number }
const { data, status, error, refresh } = await useFetch<WristbandPage>(() => operationsApi.admin.wristbands(operationId.value), {
  query,
  key: computed(() => `operations:wristbands:${operationId.value}`),
})
const rows = computed(() => data.value?.items ?? [])
const pending = computed(() => status.value === 'pending')
const loading = computed(() => pending.value && !data.value)
const refreshing = computed(() => pending.value && !!data.value)

const statusLabel = (value: OperationWristbandStatus) => t(`wristbands.statuses.${value}`, OPERATION_WRISTBAND_STATUS_LABELS[value])
const statusOptions = computed(() => [
  { label: t('wristbands.allStatuses', 'All statuses'), value: 'all' },
  ...OPERATION_WRISTBAND_STATUSES.map(value => ({ label: statusLabel(value), value })),
])
const STATUS_COLORS = { active: 'success', lost: 'warning', revoked: 'neutral' } as const
const sourceLabel = (value: OperationWristbandSource) => t(`wristbands.sources.${value}`, OPERATION_WRISTBAND_SOURCE_LABELS[value])
const sourceOptions = computed(() => [
  { label: t('wristbands.allSources', 'All sources'), value: 'all' },
  ...OPERATION_WRISTBAND_SOURCES.map(value => ({ label: sourceLabel(value), value })),
])

const personName = (band: OperationWristbandDto) => band.user ? (userDisplayName(band.user) || band.user.email || `#${band.userId}`) : `#${band.userId}`
const menuOptions = { onChanged: () => refresh() }

const RowMenu = resolveComponent('RowMenu')
const TableIdentity = resolveComponent('TableIdentity')
const StatusBadge = resolveComponent('StatusBadge')
const UBadge = resolveComponent('UBadge')

// The status badge, and under a band out of use who took it out and when.
function statusCell(band: OperationWristbandDto) {
  const badge = h(StatusBadge, { status: band.status, label: statusLabel(band.status), colors: STATUS_COLORS })
  const note = actions.revokedNote(band)
  return note ? h('div', { class: 'flex flex-col items-start gap-1' }, [badge, h('span', { 'class': 'text-muted text-xs whitespace-nowrap', 'data-wristband-revoked-by': '' }, note)]) : badge
}
const columns = computed<TableColumn<OperationWristbandDto>[]>(() => [
  {
    id: 'person',
    header: t('wristbands.person', 'Person'),
    cell: ({ row }) => h(TableIdentity, {
      title: personName(row.original),
      description: row.original.user?.email ?? (row.original.user ? null : t('wristbands.userGone', 'Deleted user')),
      avatar: row.original.user?.avatar ? { src: row.original.user.avatar } : undefined,
    }),
  },
  {
    id: 'number',
    // Not sortable: the number is stored encrypted.
    header: t('wristbands.number', 'Wristband number'),
    cell: ({ row }) => h('div', { class: 'flex items-center gap-2' }, [
      h('span', { class: 'text-highlighted font-mono tabular-nums' }, row.original.number),
      row.original.source === 'self'
        ? h(UBadge, { 'color': 'info', 'variant': 'subtle', 'size': 'sm', 'icon': 'i-lucide-smartphone', 'label': sourceLabel('self'), 'data-wristband-self': '' })
        : row.original.source === 'station'
          ? h(UBadge, { 'color': 'neutral', 'variant': 'subtle', 'size': 'sm', 'icon': 'i-lucide-scan-line', 'label': sourceLabel('station'), 'data-wristband-station': '' })
          : null,
    ]),
  },
  {
    id: 'nfcUid',
    header: t('wristbands.nfcUid', 'NFC UID'),
    cell: ({ row }) => row.original.nfcUid ? h('span', { class: 'text-muted font-mono text-xs' }, row.original.nfcUid) : emptyCell(),
  },
  {
    id: 'status',
    header: header('status', t('wristbands.status', 'Status')),
    cell: ({ row }) => statusCell(row.original),
  },
  {
    id: 'createdAt',
    header: header('createdAt', t('wristbands.added', 'Added')),
    cell: ({ row }) => h('span', { class: 'text-muted whitespace-nowrap' }, format.dateTime(row.original.createdAt)),
  },
  {
    id: 'actions',
    meta: { class: { th: 'w-0', td: 'w-0' } },
    cell: ({ row }) => h(RowMenu, {
      items: actions.menu(row.original, menuOptions),
      subject: t('wristbands.subject', 'wristband {number}', { number: row.original.number }),
    }),
  },
])

async function add() {
  if (await actions.create(operationId.value)) await refresh()
}
async function importCsv() {
  if (await actions.importCsv(operationId.value)) await refresh()
}
async function open(band: OperationWristbandDto) {
  if (await actions.edit(band)) await refresh()
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <PageToolbar>
      <UInput
        v-model="search"
        icon="i-lucide-search"
        :loading="pending"
        :placeholder="t('wristbands.search', 'Search people, or a whole number or NFC UID')"
        :aria-label="t('wristbands.search', 'Search people, or a whole number or NFC UID')"
        class="w-full sm:max-w-xs"
      />
      <USelect
        v-model="filters.wristbandStatus"
        :items="statusOptions"
        :aria-label="t('wristbands.status', 'Status')"
        class="w-40"
      />
      <USelect
        v-model="filters.wristbandSource"
        :items="sourceOptions"
        :aria-label="t('wristbands.source', 'Source')"
        class="w-44"
      />
      <UButton
        v-if="filtered"
        variant="ghost"
        color="neutral"
        icon="i-lucide-x"
        :label="t('admin.clearFilters', 'Clear filters')"
        @click="reset"
      />
    </PageToolbar>

    <UEmpty
      v-if="error && !data"
      icon="i-lucide-circle-alert"
      :title="t('wristbands.loadFailed', 'The wristbands could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="[{ label: t('tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />

    <TableCard
      v-else
      :title="t('wristbands.title', 'Wristbands')"
      :loading="loading"
      :refreshing="refreshing"
    >
      <template #actions>
        <TooltipButton
          icon="i-lucide-upload"
          size="sm"
          color="neutral"
          variant="outline"
          :label="t('wristbands.importTitle', 'Import wristbands')"
          :tooltip="t('wristbands.importTitleHint', 'Add or replace many bands at once from a CSV file')"
          data-wristband-import
          @click="importCsv"
        />
        <TooltipButton
          icon="i-lucide-plus"
          size="sm"
          :label="t('wristbands.addTitle', 'Add wristband')"
          :tooltip="t('wristbands.addTitleHint', 'Register a wristband for this operation')"
          data-wristband-add
          @click="add"
        />
      </template>
      <UTable
        v-model:sorting="sorting"
        :data="rows"
        :columns="columns"
        :sorting-options="{ manualSorting: true }"
        :ui="tableUi()"
        @select="(_: Event, row: { original: OperationWristbandDto }) => open(row.original)"
      >
        <template #empty>
          <UEmpty
            v-if="filtered"
            variant="naked"
            icon="i-lucide-search"
            :title="t('wristbands.noMatches', 'No wristband matches your search')"
            :actions="[{ label: t('admin.clearFilters', 'Clear filters'), color: 'neutral', variant: 'outline', onClick: reset }]"
          />
          <UEmpty
            v-else
            variant="naked"
            icon="i-lucide-ticket"
            :title="t('wristbands.empty', 'No wristbands yet')"
            :description="t('wristbands.emptyDescription', 'Link the bands people wear to them, one by one or from a CSV file.')"
            :actions="[{ label: t('wristbands.addTitle', 'Add wristband'), icon: 'i-lucide-plus', onClick: add }]"
          />
        </template>
      </UTable>
      <template #footer>
        <TablePagination
          v-model:page="page"
          v-model:page-size="pageSize"
          :total="data?.total ?? 0"
        />
      </template>
    </TableCard>
  </div>
</template>
