<script setup lang="ts">
import { operationsApi } from '../../utils/api'
import type { OperationDto } from '../../../types'
import { computed, surfaceClass, useCachedFetch, useFormat, useModuleT, useOperationLinks, useOperationsTranslate } from '#imports'

defineOptions({ name: 'OperationsUpcomingItem' })

// The `operations.upcoming` item of the `crew.home` dashboard: the operations the person takes part in that have not
// ended, soonest first. `GET /api/operations/me` answers `[]` until crew (or a team role) reports where they work.
const t = useModuleT('operations')
const tr = useOperationsTranslate()
const format = useFormat()
const links = useOperationLinks()

// The last response shows at once; every mount asks again, through the dashboard's one request when it is running.
const { data, error, loading } = useCachedFetch<OperationDto[]>(operationsApi.me.operations, {
  key: 'operations:dashboard:upcoming',
  ttl: 0,
  lazy: true,
  onResponseError: () => {},
})

const upcoming = computed(() => {
  const now = Date.now()
  return (data.value ?? [])
    .filter(operation => (operation.status === 'planning' || operation.status === 'active')
      && (!operation.endsAt || Date.parse(operation.endsAt) >= now))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .slice(0, 5)
})

const when = (operation: OperationDto) => operation.endsAt
  ? format.dateRange(operation.startsAt, operation.endsAt, { dateStyle: 'medium' })
  : format.date(operation.startsAt)
</script>

<template>
  <div
    v-if="loading"
    :class="[surfaceClass, 'flex h-full flex-col gap-4 p-4']"
    aria-busy="true"
  >
    <div
      v-for="index in 2"
      :key="index"
      class="flex items-center gap-3"
    >
      <USkeleton class="h-11 w-10 shrink-0 rounded-md" />
      <div class="flex flex-1 flex-col gap-2">
        <USkeleton class="h-4 w-2/3" />
        <USkeleton class="h-3 w-1/2" />
      </div>
    </div>
  </div>
  <div
    v-else-if="error && !data?.length"
    :class="[surfaceClass, 'text-error h-full p-4 text-sm']"
  >
    {{ t('dashboard.upcomingFailed', 'Could not load your operations.') }}
  </div>
  <EmptyCard
    v-else-if="!upcoming.length"
    icon="i-lucide-tent"
    :title="t('dashboard.upcomingEmpty', 'No upcoming operations')"
    :description="t('dashboard.upcomingEmptyDescription', 'The operations you work at show here.')"
  />
  <ul
    v-else
    :class="[surfaceClass, 'divide-default h-full divide-y px-4 text-sm [&>li]:py-2.5']"
  >
    <li
      v-for="operation in upcoming"
      :key="operation.id"
      class="flex items-center gap-3"
    >
      <!-- A small calendar leaf with the first day. -->
      <div
        :class="[operation.status === 'active' ? 'bg-success/10 ring-success/25 text-success' : 'bg-primary/10 ring-primary/25 text-primary', 'flex w-10 shrink-0 flex-col items-center rounded-md py-1 ring ring-inset']"
        aria-hidden="true"
      >
        <span class="text-[0.625rem] leading-none font-medium uppercase">{{ format.date(operation.startsAt, { month: 'short', dateStyle: undefined }) }}</span>
        <span class="text-highlighted text-base leading-tight font-semibold tabular-nums">{{ format.date(operation.startsAt, { day: 'numeric', dateStyle: undefined }) }}</span>
      </div>
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <NuxtLink
          v-if="operation.public"
          :to="links.operation(operation.slug)"
          class="text-highlighted truncate font-medium hover:underline"
        >
          {{ tr(operation.name) }}
        </NuxtLink>
        <span
          v-else
          class="text-highlighted truncate font-medium"
        >{{ tr(operation.name) }}</span>
        <span class="text-muted truncate text-xs">{{ when(operation) }}</span>
      </div>
    </li>
  </ul>
</template>
