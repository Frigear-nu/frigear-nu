<script setup lang="ts">
import type { ActivityPageDto } from '../../../types'
import { activityApi } from '../../utils/api'
import ActivityLines from './ActivityLines.vue'
import { useLazyFetch, useModuleT } from '#imports'

defineOptions({ name: 'ActivityRecentActivity' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// "Recent activity" on the admin dashboard: the latest lines of the whole feed, for staff with `activity:read` (the
// route checks it too).
const t = useModuleT('activity')
const { data, status } = useLazyFetch<ActivityPageDto>(activityApi.admin.list, {
  key: 'admin-activity-recent',
  query: { limit: 10 },
})
</script>

<template>
  <ListCard
    :title="framed ? undefined : t('admin.title', 'Recent activity')"
    :description="t('admin.description', 'What happened across operations and teams.')"
    :loading="(status === 'pending' || status === 'idle') && !data?.items.length"
    :is-empty="(status === 'success' || status === 'error') && !data?.items.length"
    :empty="status === 'error' ? t('admin.error', 'Could not load the activity.') : t('admin.empty', 'Nothing has happened yet.')"
  >
    <ActivityLines :items="data?.items ?? []" />
  </ListCard>
</template>
