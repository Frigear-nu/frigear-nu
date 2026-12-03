<script setup lang="ts">
import type { UpcomingEventsDto } from '../../../types'
import { eventsApi } from '../../utils/api'
import { computed, useEventLinks, useEventsTranslate, useFormat, useLazyFetch, useModuleT } from '#imports'

defineOptions({ name: 'EventsUpcomingStat' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// Stat card for the `admin.dashboard.top` area: how many published events are still to come, and the next one.
const t = useModuleT('events')
const tr = useEventsTranslate()
const format = useFormat()
const links = useEventLinks()
const { data, status } = useLazyFetch<UpcomingEventsDto>(eventsApi.admin.upcoming, { key: 'admin-events-upcoming' })
const next = computed(() => data.value?.items[0])
// A date this year without the year ("Dec 3"); older ones in full.
const shortDate = (value: string | Date) => format.date(value, new Date(value).getFullYear() === new Date().getFullYear() ? { dateStyle: undefined, month: 'short', day: 'numeric' } : {})
</script>

<template>
  <StatCard
    :label="framed ? undefined : t('admin.upcoming.stat', 'Upcoming events')"
    icon="i-lucide-calendar-days"
    :to="links.admin()"
    :value="data?.total"
    :hint="next ? t('admin.upcoming.next', 'Next: {name}, {date}', { name: tr(next.name), date: shortDate(next.startsAt) }) : data ? t('admin.upcoming.none', 'Nothing planned yet') : undefined"
    :loading="(status === 'pending' || status === 'idle') && !data"
    :empty="t('admin.upcoming.error', 'Could not load the upcoming events.')"
  />
</template>
