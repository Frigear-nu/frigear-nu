<script setup lang="ts">
import type { UpcomingEventsDto } from '../../../types'
import { eventsApi } from '../../utils/api'
import { useEventLinks, useLazyFetch, useModuleT } from '#imports'

defineOptions({ name: 'EventsUpcomingStat' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// Stat card for the `admin.dashboard.top` area: how many published events are still to come.
const t = useModuleT('events')
const links = useEventLinks()
const { data, status } = useLazyFetch<UpcomingEventsDto>(eventsApi.admin.upcoming, { key: 'admin-events-upcoming' })
</script>

<template>
  <StatCard
    :label="framed ? undefined : t('admin.upcoming.stat', 'Upcoming events')"
    icon="i-lucide-calendar-days"
    :to="links.admin()"
    :value="data?.total"
    :loading="status === 'pending' && !data"
  />
</template>
