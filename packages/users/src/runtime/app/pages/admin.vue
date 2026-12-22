<script setup lang="ts">
import { usersApi } from '../../utils/api'
import { userDisplayName } from '../../utils/profile'
import type { TableColumn } from '@nuxt/ui'
import type { UserRow, UsersPage } from '../utils/admin-user'
import { ADMIN_USERS_KEY } from '../utils/admin-user'
import { useUserActions } from '../composables/useUserActions'
import type { StatusBadgeItem } from '@frigear-nu/ui/types'
import { computed, emptyCell, errorMessage, h, navigateTo, resolveComponent, tableUi, useFetch, useFormat, useModuleT, useNuxtApp, useRoute, useRouter, useTableQuery, useTableSort, watch } from '#imports'

defineOptions({ name: 'UsersAdminPage' })

const t = useModuleT('users')
const i18n = useNuxtApp().$i18n as { t: (key: string) => string, te?: (key: string) => boolean } | undefined
const route = useRoute()
const router = useRouter()
const format = useFormat()
const actions = useUserActions()

// `all` stands for no filter (a select cannot hold an empty value).
const { page, pageSize, search, sort: sortState, filters, query, filtered, reset } = useTableQuery({
  sort: { id: 'createdAt', desc: true },
  filters: { verified: 'all', role: 'all', membership: 'all', membershipPlan: '*' },
})
const sort = useTableSort(null, sortState)
const { sorting } = sort

// Params the list does not own: the `admin.users.filters` widgets set their own (read by a `users:admin:list` hook on the
// server), and they go along with the list's query and the export.
const OWN_QUERY_KEYS = new Set(['page', 'pageSize', 'q', 'sort', 'order', ...Object.keys(filters)])
const extraQuery = computed(() => Object.fromEntries(Object.entries(route.query)
  .filter(([key, value]) => !OWN_QUERY_KEYS.has(key) && typeof value === 'string' && value !== '')) as Record<string, string>)
watch(extraQuery, () => {
  page.value = 1
}, { deep: true })
const listQuery = computed(() => ({ ...extraQuery.value, ...query.value }))
const narrowed = computed(() => filtered.value || Object.keys(extraQuery.value).length > 0)

/** Clears the search and every filter, the widgets' params too. */
async function clearFilters() {
  if (Object.keys(extraQuery.value).length) {
    await router.replace({ query: Object.fromEntries(Object.entries(route.query).filter(([key]) => OWN_QUERY_KEYS.has(key))) })
  }
  reset()
}

// `admin.users.filters`: a widget per filter of another module or the host, in the toolbar (`@frigear-nu/widget` is
// optional). It gets the route's `query` and sets its own param in the URL.
const WidgetArea = resolveComponent('WidgetArea')
const filterWidgets = typeof WidgetArea === 'string' ? undefined : WidgetArea

const { data, status, error, refresh } = await useFetch<UsersPage>(usersApi.admin.users, {
  key: ADMIN_USERS_KEY,
  query: listQuery,
})
const rows = computed(() => data.value?.items ?? [])
// The export takes the list's filters and sort but no page. An `external` link renders its `to` as a string, so build
// the whole URL here: an object `to` would become `[object Object]`.
const membershipExportHref = computed(() => {
  const url = data.value?.membershipExportUrl
  if (!url) return undefined
  const { page: _page, pageSize: _pageSize, ...filterQuery } = listQuery.value
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filterQuery)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  const search = params.toString()
  return search ? `${url}?${search}` : url
})
const hasRoles = computed(() => data.value?.hasRoles ?? false)
const hasSubscriptions = computed(() => data.value?.hasSubscriptions ?? false)
const roles = computed(() => data.value?.roles ?? [])
const forbidden = computed(() => [401, 403].includes(error.value?.statusCode ?? 0))
// Roles belong to `@frigear-nu/authorization`, which names them; a stored role no longer configured shows its name.
const roleLabels = computed(() => new Map(roles.value.map(role => [role.value, role.label])))
const roleLabel = (value: string) => roleLabels.value.get(value) ?? value
const roleFilterItems = computed(() => [{ label: t('admin.filters.allRoles', 'All roles'), value: 'all' }, ...roles.value.map(({ value, label }) => ({ value, label }))])
const membershipOptions = computed(() => [
  { label: t('admin.filters.anyMembership', 'Any membership status'), value: 'all' },
  { label: t('admin.filters.activeMember', 'Active membership'), value: 'active' },
  { label: t('admin.filters.expiredMember', 'Expired membership'), value: 'expired' },
  { label: t('admin.filters.noMembership', 'No membership'), value: 'none' },
])
const membershipPlanItems = computed(() => data.value?.membershipPlans ?? [])
const membershipPlanOptions = computed(() => [
  { label: t('admin.filters.allPlans', 'All plans'), value: '*' },
  ...membershipPlanItems.value,
])
const pending = computed(() => status.value === 'pending')
// The previous page stays on screen (dimmed) while the next one loads; skeletons only on the very first load.
const loading = computed(() => pending.value && !data.value)
const refreshing = computed(() => pending.value && !!data.value)

async function showMembers() {
  await clearFilters()
  filters.membership = 'active'
  page.value = 1
}

function selectMembership(value: string) {
  filters.membership = value
  if (value === 'none') filters.membershipPlan = '*'
}

const StatusBadge = resolveComponent('StatusBadge')
const TableIdentity = resolveComponent('TableIdentity')
const RowMenu = resolveComponent('RowMenu')

type Cell = { row: { original: UserRow } }

// The date reads quickly; hovering shows the time too.
const dateCell = (value?: string | null) => value
  ? h('time', { datetime: value, title: format.dateTime(value), class: 'tabular-nums' }, format.date(value))
  : emptyCell()

// Badges other modules and the host add to a user (`users:dto`), labelled through the app's messages.
const badgeLabel = (badge: StatusBadgeItem) => i18n?.te?.(badge.labelKey) ? i18n.t(badge.labelKey) : badge.label
const userBadges = (user: UserRow) => (user.badges ?? []).map(badge => h(StatusBadge, {
  key: badge.key,
  status: badge.key,
  colors: { [badge.key.toLowerCase()]: badge.color ?? 'neutral' },
  icon: badge.icon,
  size: 'sm',
  label: badgeLabel(badge),
}))

const columns = computed<TableColumn<UserRow>[]>(() => [
  {
    accessorKey: 'name',
    header: sort.header('name', t('admin.user', 'User')),
    cell: ({ row }: Cell) => h(TableIdentity, {
      // A user without a name goes by their email, with a person icon for an avatar.
      title: userDisplayName(row.original) || row.original.email,
      description: row.original.name ? row.original.email : null,
      avatar: { src: row.original.avatar ?? undefined, alt: row.original.name || undefined },
    }, { badges: () => userBadges(row.original) }),
  },
  ...(hasRoles.value
    ? [{
        id: 'role',
        header: sort.header('role', t('admin.roles', 'Roles')),
        cell: ({ row }: Cell) => row.original.roles?.length ? row.original.roles.map(roleLabel).join(', ') : emptyCell(),
      }]
    : []),
  ...(hasSubscriptions.value
    ? [{
        id: 'subscription',
        header: t('admin.subscription', 'Membership'),
        cell: ({ row }: Cell) => {
          const subscription = row.original.subscription
          return subscription
            ? h(StatusBadge, { status: subscription.status, label: subscription.planKey ?? subscription.status })
            : emptyCell()
        },
      }]
    : []),
  {
    id: 'verified',
    header: t('admin.verified', 'Verified'),
    cell: ({ row }) => h(StatusBadge, {
      status: row.original.emailVerifiedAt ? 'verified' : 'unverified',
      colors: { verified: 'success' },
      label: row.original.emailVerifiedAt ? t('admin.filters.verified', 'Verified') : t('admin.filters.unverified', 'Unverified'),
    }),
  },
  { accessorKey: 'lastLoginAt', header: sort.header('lastLoginAt', t('admin.lastLogin', 'Last sign-in')), cell: ({ row }: Cell) => dateCell(row.original.lastLoginAt) },
  { accessorKey: 'createdAt', header: sort.header('createdAt', t('admin.created', 'Created')), cell: ({ row }: Cell) => dateCell(row.original.createdAt) },
  {
    accessorKey: 'id',
    header: sort.header('id', 'ID'),
    meta: { class: { th: 'w-0', td: 'w-0 text-dimmed tabular-nums' } },
  },
  {
    id: 'actions',
    meta: { class: { th: 'w-0', td: 'w-0' } },
    cell: ({ row }) => h(RowMenu, { items: actions.menu(row.original), subject: row.original.name }),
  },
])

const verifiedOptions = computed(() => [
  { label: t('admin.filters.all', 'All'), value: 'all' },
  { label: t('admin.filters.verified', 'Verified'), value: 'true' },
  { label: t('admin.filters.unverified', 'Unverified'), value: 'false' },
])

function openUser(_event: Event, row: { original: UserRow }) {
  return navigateTo(actions.userPath(row.original.id))
}

// The composable opens the form and navigates to the new user's page.
const addUser = () => actions.create()
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading :title="t('admin.title', 'Users')">
      <template #actions>
        <TooltipButton
          :kbds="['meta', 'enter']"
          shortcut-level="page"
          icon="i-lucide-plus"
          :label="t('admin.create', 'Add user')"
          :tooltip="t('admin.createButtonHint', 'Create an account, with a welcome email if you choose')"
          @click="addUser"
        />
      </template>
    </PageHeading>

    <UEmpty
      v-if="error && !data"
      :icon="forbidden ? 'i-lucide-lock' : 'i-lucide-circle-alert'"
      :title="forbidden ? t('admin.forbidden', 'You do not have access to users') : t('admin.loadFailed', 'Users could not be loaded')"
      :description="errorMessage(error, '')"
      :actions="forbidden ? [] : [{ label: t('admin.tryAgain', 'Try again'), icon: 'i-lucide-rotate-ccw', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />

    <template v-else>
      <PageToolbar>
        <UInput
          v-model="search"
          class="w-full max-w-sm"
          icon="i-lucide-search"
          :loading="pending"
          :placeholder="t('admin.search', 'Search name, nickname or email...')"
        />
        <USelect
          v-model="filters.verified"
          :items="verifiedOptions"
          class="w-40"
        />
        <component
          :is="filterWidgets"
          v-if="filterWidgets"
          name="admin.users.filters"
          :context="{ query: route.query }"
          grid-class="contents"
        />
        <USelect
          v-if="hasRoles"
          v-model="filters.role"
          :items="roleFilterItems"
          class="w-48"
          icon="i-lucide-shield"
        />
        <UButton
          v-if="hasSubscriptions"
          color="neutral"
          :variant="filters.membership === 'active' ? 'soft' : 'outline'"
          icon="i-lucide-badge-check"
          :label="t('admin.filters.members', 'Members')"
          @click="showMembers"
        />
        <USelect
          v-if="hasSubscriptions"
          :model-value="filters.membership"
          :items="membershipOptions"
          :aria-label="t('admin.filters.membershipStatus', 'Membership status')"
          class="w-48"
          @update:model-value="selectMembership"
        />
        <USelect
          v-if="hasSubscriptions && membershipPlanItems.length && filters.membership !== 'none'"
          v-model="filters.membershipPlan"
          :items="membershipPlanOptions"
          :aria-label="t('admin.filters.membershipPlan', 'Membership plan')"
          class="w-40"
        />
        <TooltipButton
          v-if="membershipExportHref && filters.membership !== 'none'"
          :to="membershipExportHref"
          external
          download
          variant="outline"
          color="neutral"
          icon="i-lucide-download"
          :label="t('admin.exportMembers', 'Export members')"
          :tooltip="t('admin.exportMembersHint', 'Download all memberships matching the filters as CSV')"
        />
        <UButton
          v-if="narrowed"
          variant="ghost"
          color="neutral"
          icon="i-lucide-x"
          :label="t('admin.filters.clear', 'Clear filters')"
          @click="clearFilters"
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
          :ui="tableUi({}, { sticky: true })"
          sticky
          @select="openUser"
        >
          <template #empty>
            <UEmpty
              icon="i-lucide-users"
              variant="naked"
              :title="t('admin.empty', 'No users match')"
              :actions="[narrowed
                ? { label: t('admin.filters.clear', 'Clear filters'), color: 'neutral', variant: 'outline', onClick: clearFilters }
                : { label: t('admin.create', 'Add user'), icon: 'i-lucide-plus', onClick: addUser }]"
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
