<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { StaffProject, StaffProjectsPage } from '../utils/admin-team'
import { TEAM_OWNER_TYPES, teamOwnerText } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import { computed, emptyCell, errorMessage, h, navigateTo, resolveComponent, tableUi, useFetch, useFormat, useModuleT, useProjectActions, useTableQuery, useTableSort, useTeamLinks, useTeamsTranslate, watch } from '#imports'

defineOptions({ name: 'TeamsAdminProjectsPage' })

const t = useModuleT('teams')
const tr = useTeamsTranslate()
const format = useFormat()
const links = useTeamLinks()
const actions = useProjectActions()

// Paginated on the server; page, search (name in every language), owner and status filters and sort live in the URL.
// `all` / `''` stand for no filter.
const { page, pageSize, search, sort: sortState, filters, query, filtered, reset } = useTableQuery({
  sort: { id: 'sort', desc: false },
  filters: { ownerType: 'all', ownerId: '', status: 'all' },
})
const { sorting, header } = useTableSort(null, sortState)
// An owner id belongs to one owner type.
watch(() => filters.ownerType, () => {
  filters.ownerId = ''
})

const apiQuery = computed(() => {
  const { ownerType, status, ...rest } = query.value as Record<string, unknown>
  return {
    ...rest,
    ...(ownerType && ownerType !== 'all' ? { ownerType } : {}),
    ...(status && status !== 'all' ? { status } : {}),
  }
})
const { data, status, error, refresh } = await useFetch<StaffProjectsPage>(teamsApi.admin.projects, { query: apiQuery })

const rows = computed(() => data.value?.items ?? [])
const pending = computed(() => status.value === 'pending')
const loading = computed(() => pending.value && !data.value)
const refreshing = computed(() => pending.value && !!data.value)
const forbidden = computed(() => error.value?.statusCode === 401 || error.value?.statusCode === 403)

const ownerTypeOptions = computed(() => [
  { label: t('admin.allOwners', 'All owners'), value: 'all' },
  ...TEAM_OWNER_TYPES.map(value => ({ label: t(`admin.ownerTypes.${value}`, value === 'platform' ? 'Platform' : 'Operation'), value })),
])
const statusOptions = computed(() => [
  { label: t('projects.admin.allStatuses', 'Any time'), value: 'all' },
  { label: t('projects.admin.statuses.upcoming', 'Upcoming'), value: 'upcoming' },
  { label: t('projects.admin.statuses.active', 'Running'), value: 'active' },
  { label: t('projects.admin.statuses.ended', 'Ended'), value: 'ended' },
])
const platform = computed(() => t('admin.ownerTypes.platform', 'Platform'))
const dates = (project: StaffProject) => project.startsAt || project.endsAt
  ? format.dateRange(project.startsAt ?? project.endsAt, project.startsAt ? project.endsAt : null)
  : null

const RowMenu = resolveComponent('RowMenu')
const TableIdentity = resolveComponent('TableIdentity')
const StatusBadge = resolveComponent('StatusBadge')

const columns = computed<TableColumn<StaffProject>[]>(() => [
  {
    id: 'name',
    accessorFn: row => tr(row.name),
    header: t('projects.admin.name', 'Name'),
    cell: ({ row }) => h(TableIdentity, { title: tr(row.original.name), description: tr(row.original.description) || null }),
  },
  {
    accessorKey: 'startsAt',
    header: header('startsAt', t('projects.admin.dates', 'Dates')),
    cell: ({ row }) => dates(row.original) ? h('span', { class: 'tabular-nums' }, dates(row.original)!) : emptyCell(),
  },
  {
    id: 'owner',
    header: t('projects.admin.owner', 'Owner'),
    cell: ({ row }) => h('span', { class: 'text-muted' }, teamOwnerText(row.original, tr, platform.value)),
  },
  {
    accessorKey: 'teamCount',
    header: t('projects.admin.teams', 'Teams'),
    cell: ({ row }) => row.original.teamCount ? h('span', { class: 'tabular-nums' }, String(row.original.teamCount)) : emptyCell(),
  },
  {
    accessorKey: 'memberCount',
    header: t('projects.admin.leadsAndMembers', 'Leads and members'),
    cell: ({ row }) => row.original.memberCount ? h('span', { class: 'tabular-nums' }, String(row.original.memberCount)) : emptyCell(),
  },
  {
    id: 'public',
    header: t('projects.admin.publicPage', 'Public page'),
    cell: ({ row }) => {
      const shown = row.original.public && !!row.original.slug
      return h(StatusBadge, {
        status: shown ? 'shown' : 'hidden',
        label: shown ? t('admin.visibilityShown', 'Shown') : t('admin.visibilityHidden', 'Hidden'),
        colors: { shown: 'success', hidden: 'neutral' },
      })
    },
  },
  {
    id: 'actions',
    meta: { class: { th: 'w-0', td: 'w-0' } },
    cell: ({ row }) => h(RowMenu, { items: actions.menu(row.original, { onRemoved: refresh, onChanged: refresh }), subject: tr(row.original.name) }),
  },
])

const ownerFixed = computed(() => filters.ownerType !== 'all' && (filters.ownerType === 'platform' || !!filters.ownerId))
const create = () => actions.create(ownerFixed.value ? { owner: { ownerType: filters.ownerType, ownerId: filters.ownerType === 'platform' ? null : filters.ownerId } } : {})
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading
      :title="t('projects.admin.title', 'Projects')"
      :description="t('projects.admin.listDescription', 'Projects that several teams work on, with their project leads and the teams on each.')"
    >
      <template #actions>
        <TooltipButton
          :kbds="['meta', 'enter']"
          shortcut-level="page"
          icon="i-lucide-plus"
          :label="t('projects.admin.create', 'Add project')"
          :tooltip="t('projects.admin.createHint', 'Set up a new project, then add its leads and teams')"
          @click="create()"
        />
      </template>
    </PageHeading>

    <UEmpty
      v-if="error && !data"
      :icon="forbidden ? 'i-lucide-lock' : 'i-lucide-circle-alert'"
      :title="forbidden ? t('projects.admin.forbidden', 'You do not have access to projects') : t('projects.admin.loadFailed', 'Projects could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="forbidden ? [] : [{ label: t('tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />

    <template v-else>
      <PageToolbar>
        <UInput
          v-model="search"
          icon="i-lucide-search"
          :loading="pending"
          :placeholder="t('projects.admin.search', 'Search projects')"
          :aria-label="t('projects.admin.search', 'Search projects')"
          class="w-full sm:max-w-xs"
        />
        <USelect
          v-model="filters.ownerType"
          :items="ownerTypeOptions"
          :aria-label="t('projects.admin.owner', 'Owner')"
          class="w-44"
        />
        <div
          v-if="filters.ownerType !== 'all' && filters.ownerType !== 'platform'"
          class="w-56"
        >
          <OwnerSelect
            :model-value="filters.ownerId || null"
            :type="filters.ownerType"
            :aria-label="t('projects.admin.owner', 'Owner')"
            @update:model-value="(value: string | null | undefined) => filters.ownerId = value ?? ''"
          />
        </div>
        <USelect
          v-model="filters.status"
          :items="statusOptions"
          :aria-label="t('projects.admin.status', 'Status')"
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

      <TableCard
        :loading="loading"
        :refreshing="refreshing"
      >
        <UTable
          v-model:sorting="sorting"
          :data="rows"
          :columns="columns"
          :sorting-options="{ manualSorting: true }"
          :ui="tableUi()"
          @select="(_: Event, row: { original: StaffProject }) => navigateTo(links.adminProject(row.original.id))"
        >
          <template #empty>
            <UEmpty
              v-if="filtered"
              variant="naked"
              icon="i-lucide-search"
              :title="t('projects.admin.noMatches', 'No projects match your search')"
              :actions="[{ label: t('admin.clearFilters', 'Clear filters'), color: 'neutral', variant: 'outline', onClick: reset }]"
            />
            <UEmpty
              v-else
              variant="naked"
              icon="i-lucide-folder-kanban"
              :title="t('projects.admin.empty', 'No projects yet')"
              :description="t('projects.admin.emptyDescription', 'Add a project, such as a festival build, and the teams that work on it.')"
              :actions="[{ label: t('projects.admin.create', 'Add project'), icon: 'i-lucide-plus', onClick: () => create() }]"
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
