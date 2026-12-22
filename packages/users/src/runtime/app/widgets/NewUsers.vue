<script setup lang="ts">
import { usersApi } from '../../utils/api'
import type { UserRow } from '../utils/admin-user'
import { computed, statusColor, useFormat, useLazyFetch, useLocaleLink, useModuleT, useRuntimeConfig } from '#imports'

defineOptions({ name: 'UsersNewUsersWidget' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

const t = useModuleT('users')
const format = useFormat()
const { localize } = useLocaleLink()
const adminPage = useRuntimeConfig().public.users?.pages?.admin
const listPath = adminPage ? localize(adminPage.replace(/\/+$/, '')) : undefined
const { data, status } = useLazyFetch<UserRow[]>(usersApi.admin.new, { key: 'admin-users-new', default: () => [] })
// The six newest: a glance, the full list is one click away.
const users = computed(() => data.value?.slice(0, 6) ?? [])
</script>

<template>
  <ListCard
    :title="framed ? undefined : t('admin.newUsers.title', 'New users')"
    :description="t('admin.newUsers.description', 'Signed up in the last 30 days.')"
    :loading="(status === 'pending' || status === 'idle') && !users?.length"
    :is-empty="(status === 'success' || status === 'error') && !users?.length"
    :empty="status === 'error' ? t('admin.newUsers.error', 'Could not load the new users.') : t('admin.newUsers.empty', 'Nobody new yet.')"
    :to="listPath"
    :to-label="t('admin.allUsers', 'All users')"
  >
    <li
      v-for="user in users"
      :key="user.id"
      class="flex items-center gap-3"
    >
      <!-- A user without a name goes by their email, with a person icon for an avatar. -->
      <TableIdentity
        class="flex-1"
        :title="user.name || user.email"
        :description="user.name ? user.email : undefined"
        :avatar="{ src: user.avatar ?? undefined, alt: user.name || undefined }"
        :to="listPath ? `${listPath}/${user.id}` : undefined"
      >
        <template
          v-if="user.subscription"
          #badges
        >
          <UBadge
            size="sm"
            variant="subtle"
            :color="statusColor(user.subscription.status)"
            :label="user.subscription.planKey ?? user.subscription.status"
          />
        </template>
      </TableIdentity>
      <time
        class="text-muted shrink-0 text-xs tabular-nums"
        :datetime="user.createdAt"
      >{{ format.shortDate(user.createdAt) }}</time>
    </li>
  </ListCard>
</template>
