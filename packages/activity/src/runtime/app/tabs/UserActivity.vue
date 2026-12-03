<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { ActivityItemDto, ActivityPageDto } from '../../../types'
import { activityApi } from '../../utils/api'
import { computed, emptyCell, errorMessage, h, resolveComponent, tableUi, useActivityEntryActions, useActivityItem, useFetch, useFormat, useLocaleLink, useModuleT } from '#imports'

defineOptions({ name: 'ActivityUserActivityTab' })

// The "Activity" tab activity adds to the users admin's user page (`admin.users`), for `activity:admin`: what the user
// did and what was done to them, shared with a feed or not, newest first. A row opens its record when it has a page.
const props = defineProps<{ user: { id: number, name: string } }>()

const t = useModuleT('activity')
const format = useFormat()
const { localize } = useLocaleLink()
const item = useActivityItem()
const actions = useActivityEntryActions()

const { data, status, error, refresh } = await useFetch<ActivityPageDto>(activityApi.admin.list, {
  query: { user: props.user.id, limit: 50 },
  key: `activity-user-${props.user.id}`,
})
const loading = computed(() => status.value === 'pending' && !data.value)
const rows = computed(() => data.value?.items ?? [])

const TableIdentity = resolveComponent('TableIdentity')
const RowMenu = resolveComponent('RowMenu')
const UIcon = resolveComponent('UIcon')
const ULink = resolveComponent('ULink')

const columns = computed<TableColumn<ActivityItemDto>[]>(() => [
  {
    id: 'action',
    header: t('table.action', 'What happened'),
    cell: ({ row }) => h('div', { class: 'flex items-center gap-3' }, [
      h(UIcon, { name: row.original.icon, class: 'text-muted size-4 shrink-0' }),
      h(TableIdentity, {
        title: item.label(row.original),
        description: row.original.count > 1 ? t('times', '{count} times', { count: row.original.count }) : undefined,
      }),
    ]),
  },
  {
    id: 'actor',
    header: t('table.actor', 'Who'),
    cell: ({ row }) => String(row.original.actor?.id) === String(props.user.id)
      ? t('table.thisUser', '{name} (this user)', { name: item.actorName(row.original) })
      : item.actorName(row.original),
  },
  {
    id: 'target',
    header: t('table.target', 'Record'),
    cell: ({ row }) => {
      const label = item.targetLabel(row.original) ?? row.original.target?.type
      if (!label) return emptyCell()
      const path = actions.pathOf(row.original)
      return path ? h(ULink, { to: path, class: 'text-primary hover:underline', onClick: (e: Event) => e.stopPropagation() }, () => label) : label
    },
  },
  {
    id: 'when',
    header: t('table.when', 'When'),
    cell: ({ row }) => h('time', { class: 'tabular-nums', datetime: row.original.createdAt }, format.dateTime(row.original.createdAt)),
  },
  {
    id: 'actions',
    meta: { class: { th: 'w-0', td: 'w-0' } },
    cell: ({ row }) => h(RowMenu, { items: actions.menu(row.original, { onRemoved: () => refresh() }), subject: item.label(row.original) }),
  },
])
</script>

<template>
  <div data-activity-user-tab>
    <UAlert
      v-if="error && !data"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="t('user.loadFailed', 'The activity could not be loaded')"
      :description="errorMessage(error, '')"
    />
    <TableCard
      v-else-if="loading"
      loading
    />
    <UEmpty
      v-else-if="!rows.length"
      icon="i-lucide-activity"
      :title="t('user.empty', 'No activity yet')"
      :description="t('user.emptyDescription', 'What {name} does, and what is done to them, shows here.', { name: props.user.name })"
      :actions="[{ label: t('user.auditLog', 'Open the audit log'), icon: 'i-lucide-scroll-text', to: localize('/admin/audit-log') }]"
    />
    <TableCard
      v-else
      :title="t('user.title', 'Activity')"
      :description="t('user.description', 'What {name} did and what was done to them, newest first. Entries that were only for them are included.', { name: props.user.name })"
    >
      <UTable
        :data="rows"
        :columns="columns"
        :ui="tableUi()"
        @select="(_: Event, row: { original: ActivityItemDto }) => actions.open(row.original)"
      />
    </TableCard>
  </div>
</template>
