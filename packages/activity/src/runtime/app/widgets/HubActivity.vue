<script setup lang="ts">
import type { ActivityPageDto } from '../../../types'
import { activityApi } from '../../utils/api'
import ActivityLines from './ActivityLines.vue'
import { computed, surfaceClass, useDashboardItem, useLazyFetch, watchEffect } from '#imports'

defineOptions({ name: 'ActivityHubActivity' })

// "What's happening" (`activity.feed`) on the signed-in hub: the viewer's own feed, the actions in their operations,
// teams and their own. The frame shows the skeleton and the error; with nothing to show the item leaves the dashboard
// (`empty`, the item is `optional`).
const item = useDashboardItem()
const { data, status, error, refresh } = useLazyFetch<ActivityPageDto>(activityApi.me, {
  key: 'activity-hub-feed',
  query: { limit: 8 },
})
const items = computed(() => data.value?.items ?? [])

watchEffect(() => {
  const loading = status.value === 'pending' || status.value === 'idle'
  item.loading.value = loading && !items.value.length
  item.error.value = items.value.length ? null : error.value ?? null
  // `empty` is newer than `useDashboardItem()` itself: an older `@frigear-nu/dashboard` shows the title over nothing.
  if (item.empty) item.empty.value = !loading && !error.value && !items.value.length
})
item.onRefresh(refresh)
</script>

<template>
  <ul
    v-if="items.length"
    :class="[surfaceClass, 'divide-default h-full divide-y px-4 text-sm [&>li]:py-2.5']"
    data-activity-hub
  >
    <ActivityLines :items="items" />
  </ul>
</template>
