<script setup lang="ts">
import type { UpcomingEventsDto } from '../../../types'
import { eventsApi } from '../../utils/api'
import { useEventLinks, useEventsTranslate, useFormat, useLazyFetch, useModuleT } from '#imports'

defineOptions({ name: 'EventsUpcomingList' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// List card for the `admin.dashboard.side` area: the next published events, each with a small date tile.

const t = useModuleT('events')
const format = useFormat()
const tr = useEventsTranslate()
const links = useEventLinks()
const { data, status } = useLazyFetch<UpcomingEventsDto>(eventsApi.admin.upcoming, { key: 'admin-events-upcoming' })
</script>

<template>
  <ListCard
    :title="framed ? undefined : t('admin.upcoming.title', 'Upcoming events')"
    :loading="(status === 'pending' || status === 'idle') && !data"
    :is-empty="!data?.items.length"
    :empty="status === 'error' ? t('admin.upcoming.error', 'Could not load the upcoming events.') : t('admin.upcoming.empty', 'No upcoming events.')"
    :to="links.admin()"
    :to-label="t('admin.upcoming.all', 'All events')"
  >
    <li
      v-for="item in data?.items"
      :key="item.id"
      class="flex min-w-0 items-center gap-3"
    >
      <time
        :datetime="item.startsAt"
        class="bg-primary/10 text-primary flex size-10 shrink-0 flex-col items-center justify-center rounded-md leading-none"
      >
        <span class="text-[10px] font-medium uppercase">{{ format.date(item.startsAt, { dateStyle: undefined, month: 'short' }) }}</span>
        <span class="text-sm font-semibold tabular-nums">{{ format.date(item.startsAt, { dateStyle: undefined, day: 'numeric' }) }}</span>
      </time>
      <div class="min-w-0 flex-1">
        <NuxtLink
          :to="links.adminEvent(item.id)"
          class="text-highlighted block truncate font-medium hover:underline"
        >
          {{ tr(item.name) }}
        </NuxtLink>
        <p class="text-muted truncate text-xs">
          {{ format.time(item.startsAt) }}<template v-if="item.location">
            · {{ tr(item.location) }}
          </template>
        </p>
      </div>
    </li>
  </ListCard>
</template>
