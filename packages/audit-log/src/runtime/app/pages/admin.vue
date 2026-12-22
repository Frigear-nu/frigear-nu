<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Page } from '@frigear-nu/module-kit/server'
import { authApi } from '@frigear-nu/auth/api'
import type { AuditEntryDto } from '../../../types'
import { auditApi } from '../../utils/api'
import { AUDIT_KIND_COLORS, AUDIT_KINDS } from '../../utils/kinds'
import { auditAccess } from '../../access'
import { computed, emptyCell, errorMessage, h, resolveComponent, tableUi, useFetch, useFormat, useLazyFetch, useModuleT, useRoute, useRouter, useTableQuery } from '#imports'

defineOptions({ name: 'AuditLogAdminPage' })

// The staff page: the log, newest first, by kind ("Downloads" first), module, period and a search on the action or
// target id. A row opens the entry in a slideover (`?entry=<id>`, so it can be linked). `audit-export:pii` holders get
// the CSV export of what the filters match.
const t = useModuleT('audit')
const format = useFormat()
const route = useRoute()
const router = useRouter()

const DAY_MS = 24 * 60 * 60 * 1000
const RANGES = { day: 1, week: 7, month: 30, year: 365 } as const
type Range = keyof typeof RANGES

// Paginated on the server; page, search, kind, module and period live in the URL. `all` stands for no filter.
const { page, pageSize, search, query, filters, filtered, reset } = useTableQuery({
  pageSize: 50,
  sort: { id: 'createdAt', desc: true },
  filters: { kind: 'all', module: 'all', range: 'all' },
})

// The period as a `from` date (UTC, day precision), so the server and the browser send the same query.
const from = computed(() => {
  const days = RANGES[filters.range as Range]
  return days ? new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10) : undefined
})
const apiQuery = computed(() => ({ ...query.value, range: undefined, from: from.value }))
const { data, status, error, refresh } = await useFetch<Page<AuditEntryDto>>(auditApi.admin.list, { query: apiQuery })

const { data: access } = await useFetch<{ permissions?: string[] }>(authApi.me.access, { key: 'audit-log:access', default: () => ({ permissions: [] }), onResponseError: () => {} })
const canExport = computed(() => !!access.value?.permissions?.includes(auditAccess.permissions['audit-export:pii']))

// The module names for the filter: secondary, so it does not hold up the page.
const { data: modules } = useLazyFetch<string[]>(auditApi.admin.modules, { key: 'audit-log:modules', default: () => [] })

const rows = computed(() => data.value?.items ?? [])
const pending = computed(() => status.value === 'pending')
const loading = computed(() => pending.value && !data.value)
const refreshing = computed(() => pending.value && !!data.value)
const forbidden = computed(() => error.value?.statusCode === 401 || error.value?.statusCode === 403)
const showToolbar = computed(() => filtered.value || (data.value?.total ?? 0) > 8)

/**
 * The export link: the API path with the filters that are on, and nothing else (no page, no sort, no `all`). A plain
 * string, so the browser downloads it as it is.
 */
const exportHref = computed(() => {
  const params = new URLSearchParams()
  const active: Record<string, string | undefined> = { q: query.value.q, kind: filters.kind, module: filters.module, from: from.value }
  for (const [key, value] of Object.entries(active)) {
    if (value && value !== 'all') params.set(key, value)
  }
  const search = params.toString()
  return search ? `${auditApi.admin.export}?${search}` : auditApi.admin.export
})

const kindLabel = (kind: string) => t(`kinds.${kind}`, { download: 'Downloads', change: 'Change', access: 'Access', security: 'Security', other: 'Other' }[kind] ?? kind)
const credentialLabel = (credential: string) => t(`credentials.${credential}`, { session: 'Session', token: 'API token', oauth: 'OAuth app', system: 'System', anonymous: 'Not signed in' }[credential] ?? credential)
// Other modules name their actions in their own locale files (`audit.actions.<action>`); the raw action otherwise.
const actionLabel = (action: string) => t(`actions.${action}`, action)
// A user without a name goes by their id.
const actorName = (entry: AuditEntryDto) => entry.actor?.name
  || (entry.actor ? t('admin.unnamedUser', 'User {id}', { id: entry.actor.id }) : undefined)
  || (entry.actorId ? t('admin.unknownUser', 'Deleted user {id}', { id: entry.actorId }) : t('system', 'System'))
const targetOf = (entry: AuditEntryDto) => [entry.targetType, entry.targetId].filter(Boolean).join(' ')

const kindOptions = computed(() => [
  { value: 'all', label: t('admin.allKinds', 'All kinds') },
  ...AUDIT_KINDS.map(kind => ({ value: kind, label: kindLabel(kind) })),
])
const moduleOptions = computed(() => [
  { value: 'all', label: t('admin.allModules', 'All modules') },
  ...[...new Set([...(modules.value ?? []), ...(filters.module !== 'all' ? [filters.module] : [])])].map(name => ({ value: name, label: name })),
])
const rangeOptions = computed(() => [
  { value: 'all', label: t('admin.anyTime', 'Any time') },
  { value: 'day', label: t('ranges.day', 'Last 24 hours') },
  { value: 'week', label: t('ranges.week', 'Last 7 days') },
  { value: 'month', label: t('ranges.month', 'Last 30 days') },
  { value: 'year', label: t('ranges.year', 'Last year') },
])

const TableIdentity = resolveComponent('TableIdentity')
const StatusBadge = resolveComponent('StatusBadge')

const columns = computed<TableColumn<AuditEntryDto>[]>(() => [
  {
    id: 'time',
    header: t('admin.time', 'Time'),
    cell: ({ row }) => h('span', { class: 'tabular-nums whitespace-nowrap' }, format.dateTime(row.original.createdAt)),
  },
  {
    id: 'actor',
    header: t('admin.actor', 'Who'),
    cell: ({ row }) => h(TableIdentity, { title: actorName(row.original), description: credentialLabel(row.original.credential) }),
  },
  {
    id: 'action',
    header: t('admin.action', 'Action'),
    cell: ({ row }) => h('div', { class: 'flex flex-col' }, [
      h('span', { class: 'text-highlighted' }, actionLabel(row.original.action)),
      h('span', { class: 'text-xs text-muted' }, row.original.module),
    ]),
  },
  {
    id: 'kind',
    header: t('admin.kind', 'Kind'),
    cell: ({ row }) => h(StatusBadge, { status: row.original.kind, label: kindLabel(row.original.kind), colors: AUDIT_KIND_COLORS }),
  },
  {
    id: 'target',
    header: t('admin.target', 'Target'),
    cell: ({ row }) => {
      const target = targetOf(row.original)
      return target ? h('span', { class: 'font-mono text-xs break-all' }, target) : emptyCell()
    },
  },
])

// The entry in the slideover, from the URL (`?entry=<id>`) among the rows on screen.
const selectedId = computed(() => typeof route.query.entry === 'string' ? route.query.entry : null)
const selected = computed(() => selectedId.value ? rows.value.find(entry => entry.id === selectedId.value) ?? null : null)

function open(entry: AuditEntryDto) {
  void router.replace({ query: { ...route.query, entry: entry.id } })
}

function close() {
  const { entry: _entry, ...rest } = route.query
  void router.replace({ query: rest })
}

const details = computed(() => {
  const entry = selected.value
  if (!entry) return []
  return [
    { key: 'time', label: t('admin.time', 'Time'), value: format.dateTime(entry.createdAt) },
    { key: 'action', label: t('admin.action', 'Action'), value: actionLabel(entry.action) },
    { key: 'kind', label: t('admin.kind', 'Kind'), value: kindLabel(entry.kind) },
    { key: 'module', label: t('admin.module', 'Module'), value: entry.module },
    { key: 'actor', label: t('admin.actor', 'Who'), value: actorName(entry) },
    { key: 'credential', label: t('admin.credential', 'Signed in with'), value: credentialLabel(entry.credential) },
    { key: 'target', label: t('admin.target', 'Target'), value: targetOf(entry) || null },
  ]
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading
      :title="t('admin.title', 'Audit log')"
      :description="t('admin.description', 'Who downloaded, changed and reached what, and when. Entries are never edited.')"
    >
      <template
        v-if="canExport && !forbidden"
        #actions
      >
        <TooltipButton
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          :label="t('admin.export', 'Export audit log')"
          :tooltip="t('admin.exportHint', 'Download every entry the filters match as a CSV file; the download is recorded too')"
          :to="exportHref"
          external
          download
          data-audit-export
        />
      </template>
    </PageHeading>

    <UEmpty
      v-if="error && !data"
      :icon="forbidden ? 'i-lucide-lock' : 'i-lucide-circle-alert'"
      :title="forbidden ? t('admin.forbidden', 'You are not allowed to see the audit log') : t('admin.loadFailed', 'The audit log could not be loaded')"
      :description="forbidden ? undefined : errorMessage(error, '')"
      :actions="forbidden ? [] : [{ label: t('admin.tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />

    <template v-else>
      <PageToolbar v-if="showToolbar">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          :loading="pending"
          :placeholder="t('admin.search', 'Search actions and ids')"
          :aria-label="t('admin.search', 'Search actions and ids')"
          class="w-full sm:max-w-xs"
        />
        <USelect
          v-model="filters.kind"
          :items="kindOptions"
          :aria-label="t('admin.kind', 'Kind')"
          class="w-40"
        />
        <USelect
          v-model="filters.module"
          :items="moduleOptions"
          :aria-label="t('admin.module', 'Module')"
          class="w-44"
        />
        <USelect
          v-model="filters.range"
          :items="rangeOptions"
          :aria-label="t('admin.range', 'When')"
          class="w-40"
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
          :data="rows"
          :columns="columns"
          :ui="tableUi()"
          data-audit-table
          @select="(_: Event, row: { original: AuditEntryDto }) => open(row.original)"
        >
          <template #empty>
            <UEmpty
              v-if="filtered"
              variant="naked"
              icon="i-lucide-search"
              :title="t('admin.noMatches', 'No entries match')"
              :actions="[{ label: t('admin.clearFilters', 'Clear filters'), color: 'neutral', variant: 'outline', onClick: reset }]"
            />
            <UEmpty
              v-else
              variant="naked"
              icon="i-lucide-scroll-text"
              :title="t('admin.empty', 'Nothing recorded yet')"
              :description="t('admin.emptyDescription', 'Downloads and other actions the modules record show up here.')"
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

    <USlideover
      :open="!!selected"
      :title="selected ? actionLabel(selected.action) : t('admin.entry', 'Audit entry')"
      :description="selected?.id"
      :ui="{ footer: 'justify-end gap-2' }"
      @update:open="(value: boolean) => { if (!value) close() }"
    >
      <template #body>
        <div
          v-if="selected"
          class="flex flex-col gap-4"
          data-audit-entry
        >
          <DescriptionList
            :items="details"
            :empty="t('admin.noTarget', 'None')"
          >
            <template #kind>
              <StatusBadge
                :status="selected.kind"
                :label="kindLabel(selected.kind)"
                :colors="AUDIT_KIND_COLORS"
              />
            </template>
            <template
              v-if="targetOf(selected)"
              #target
            >
              <span class="font-mono text-xs break-all">{{ targetOf(selected) }}</span>
            </template>
          </DescriptionList>
          <div
            v-if="selected.data"
            class="flex flex-col gap-2"
          >
            <p class="text-sm font-medium text-highlighted">
              {{ t('admin.data', 'Details') }}
            </p>
            <pre class="text-xs font-mono whitespace-pre-wrap break-all rounded-md bg-elevated p-3">{{ JSON.stringify(selected.data, null, 2) }}</pre>
          </div>
        </div>
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          :label="t('admin.close', 'Close')"
          @click="close"
        />
      </template>
    </USlideover>
  </div>
</template>
