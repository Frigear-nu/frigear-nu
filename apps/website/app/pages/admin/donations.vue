<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { translate } from '@frigear-nu/ui/translated'
import { donationsApi } from '#shared/donations'
import type { AdminDonation, DonationOperation } from '#shared/donations'

definePageMeta({ authorize: 'donations:manage' })

const t = useModuleT('donationsAdmin')
const format = useFormat()
const { page, pageSize, search, sort, query } = useTableQuery({ sort: { id: 'donatedOn', desc: true } })
const { sorting, header } = useTableSort(null, sort)
const [{ data, status, error, refresh }, operationList] = await Promise.all([
  useFetch(donationsApi.admin, { query }),
  useFetch<DonationOperation[]>(donationsApi.operations),
])
const actions = useDonationActions(operationList.data, refresh)
const loadError = computed(() => error.value ?? operationList.error.value)

const StatusBadge = resolveComponent('StatusBadge')
const RowMenu = resolveComponent('RowMenu')
const columns = computed<TableColumn<AdminDonation>[]>(() => [
  { accessorKey: 'recipientName', header: header('recipientName', t('recipient', 'Recipient organisation')) },
  {
    accessorKey: 'amountOre',
    header: header('amountOre', t('amountDkk', 'Amount (DKK)')),
    cell: ({ row }) => format.money(row.original.amountOre, 'DKK'),
  },
  {
    accessorKey: 'donatedOn',
    header: header('donatedOn', t('date', 'Donation date')),
    cell: ({ row }) => format.date(row.original.donatedOn, { timeZone: 'UTC' }),
  },
  {
    id: 'operation',
    header: t('operation', 'Operation'),
    cell: ({ row }) => row.original.operation ? translate(row.original.operation.name, format.locale.value) : emptyCell(),
  },
  {
    id: 'visibility',
    header: t('visibility', 'Visibility'),
    cell: ({ row }) => h(StatusBadge, {
      status: row.original.public ? 'active' : 'hidden',
      label: row.original.public ? t('public', 'Public') : t('hidden', 'Hidden'),
    }),
  },
  {
    id: 'actions',
    meta: { class: { th: 'w-0', td: 'w-0' } },
    cell: ({ row }) => h(RowMenu, { items: actions.menu(row.original), subject: row.original.recipientName }),
  },
])

async function retry() {
  await Promise.all([refresh(), operationList.refresh()])
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading
      :title="t('title', 'Donations')"
      :description="t('description', 'Manage donations to other organisations.')"
    >
      <template #actions>
        <TooltipButton
          color="neutral"
          variant="outline"
          icon="i-lucide-upload"
          :label="t('import', 'Import donations')"
          :tooltip="t('importTooltip', 'Add historical donations from a CSV spreadsheet.')"
          @click="actions.importCsv"
        />
        <TooltipButton
          icon="i-lucide-plus"
          :label="t('add', 'Add donation')"
          :tooltip="t('addTooltip', 'Record a donation to another organisation.')"
          :kbds="['meta', 'enter']"
          shortcut-level="page"
          :disabled="!!operationList.error.value"
          @click="actions.create"
        />
      </template>
    </PageHeading>
    <UEmpty
      v-if="loadError"
      icon="i-lucide-circle-alert"
      :title="t('loadError', 'Could not load donations')"
      :actions="[{ label: t('retry', 'Try again'), onClick: retry }]"
    />
    <template v-else>
      <PageToolbar v-if="(data?.total ?? 0) > 8 || search">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          :placeholder="t('search', 'Search by recipient')"
          :aria-label="t('search', 'Search by recipient')"
        />
      </PageToolbar>
      <TableCard
        :loading="status === 'pending' && !data"
        :refreshing="status === 'pending' && !!data"
      >
        <UTable
          v-model:sorting="sorting"
          :data="data?.items ?? []"
          :columns="columns"
          :ui="tableUi()"
          :sorting-options="{ manualSorting: true }"
          @select="(_: Event, row: { original: AdminDonation }) => actions.edit(row.original)"
        >
          <template #empty>
            <UEmpty
              variant="naked"
              icon="i-lucide-hand-heart"
              :title="search ? t('noMatches', 'No matching donations') : t('empty', 'No donations recorded yet')"
              :actions="search
                ? [{ label: t('clearSearch', 'Clear search'), onClick: () => { search = '' } }]
                : [{ label: t('add', 'Add donation'), onClick: actions.create }]"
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
    </template>
  </div>
</template>
