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
// A date this year without the year ("Dec 3"); older ones in full.
const shortDate = (value: string | Date) => format.date(value, new Date(value).getFullYear() === new Date().getFullYear() ? { dateStyle: undefined, month: 'short', day: 'numeric' } : {})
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
      <UAvatar
        :src="user.avatar ?? undefined"
        :alt="user.name"
        size="sm"
      />
      <div class="min-w-0 flex-1">
        <div class="flex min-w-0 items-center gap-2">
          <NuxtLink
            v-if="listPath"
            :to="`${listPath}/${user.id}`"
            class="text-highlighted truncate font-medium hover:underline"
          >{{ user.name }}</NuxtLink>
          <span
            v-else
            class="text-highlighted truncate font-medium"
          >{{ user.name }}</span>
          <UBadge
            v-if="user.subscription"
            size="sm"
            variant="subtle"
            :color="statusColor(user.subscription.status)"
            :label="user.subscription.planKey ?? user.subscription.status"
          />
        </div>
        <p class="text-muted truncate text-xs">
          {{ user.email }}
        </p>
      </div>
      <time
        class="text-muted shrink-0 text-xs tabular-nums"
        :datetime="user.createdAt"
      >{{ shortDate(user.createdAt) }}</time>
    </li>
  </ListCard>
</template>
