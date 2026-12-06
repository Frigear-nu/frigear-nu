<script setup lang="ts">
import { shiftsApi } from '../../utils/api'
import type { MyShiftDto } from '../../../types'
import { computed, surfaceClass, useCachedFetch, useDashboardItem, useFormat, useModuleT, useShiftsFormat, useShiftsLinks, useShiftsTranslate, watchEffect } from '#imports'

defineOptions({ name: 'ShiftsNextItem' })

// `homeTab`: drawn on the mobile Home tab (`@frigear-nu/dashboard`), where no shift means nothing at all, not an empty card.
const props = defineProps<{ homeTab?: boolean }>()

// The `shifts.next` item of the `crew.home` dashboard: my next shift (or the one running now), with a link to its page,
// where the QR pass shows from `checkInOpensMinutes` before it starts. `GET /api/shifts/me` lists the shifts that have
// not ended, soonest first, cancelled ones left out.
const t = useModuleT('shifts')
const tr = useShiftsTranslate()
const format = useShiftsFormat()
const links = useShiftsLinks()

// The last response shows at once (also after a restart of the mobile app); every mount asks again in the background.
const { data, error, loading, refresh } = useCachedFetch<MyShiftDto[]>(shiftsApi.me.shifts, {
  key: 'shifts:dashboard:next',
  ttl: 0,
  lazy: true,
  query: { from: new Date().toISOString() },
  onResponseError: () => {},
})
// A remembered response may hold shifts that have ended since: never shown as the next one.
const next = computed(() => (data.value ?? []).find(item => (item.assignment.status === 'assigned' || item.assignment.status === 'attended')
  && Date.parse(item.shift.endsAt) > Date.now()))
// The calendar leaf's month and day, in the shifts time zone like the range beside it.
const dates = useFormat()
const leaf = (value: string, part: 'month' | 'day') => dates.date(value, { dateStyle: undefined, timeZone: format.timeZone, ...(part === 'month' ? { month: 'short' } : { day: 'numeric' }) })
const running = computed(() => !!next.value && Date.parse(next.value.shift.startsAt) <= Date.now())

// "See my shifts" in the item's header, next to the title, once there is a shift (the empty card has its own button).
// `link` is newer than `useDashboardItem()`: an older `@frigear-nu/dashboard` has none. `bind` (newer still) lets the
// server render the link too.
const item = useDashboardItem()
const shiftsLink = { to: links.shifts(), label: t('dashboard.allShifts', 'See my shifts') }
if (item.bind) item.bind({ link: shiftsLink, showLink: () => !!next.value })
else watchEffect(() => {
  if (item.link) item.link.value = next.value ? shiftsLink : null
})
</script>

<template>
  <div
    v-if="loading"
    :class="[surfaceClass, 'flex h-full gap-4 p-4']"
    aria-busy="true"
  >
    <USkeleton class="h-16 w-14 shrink-0 rounded-lg" />
    <div class="flex flex-1 flex-col gap-2 pt-1">
      <USkeleton class="h-5 w-2/3" />
      <USkeleton class="h-4 w-1/2" />
      <USkeleton class="h-3 w-1/3" />
    </div>
  </div>
  <div
    v-else-if="error && !data?.length"
    :class="[surfaceClass, 'text-error h-full p-4 text-sm']"
  >
    {{ t('dashboard.nextFailed', 'Could not load your shifts.') }}
  </div>
  <template v-else-if="!next && props.homeTab" />
  <EmptyCard
    v-else-if="!next"
    icon="i-lucide-calendar-clock"
    :title="t('dashboard.nextEmpty', 'No upcoming shifts')"
    :description="t('dashboard.nextEmptyDescription', 'Your next shift shows here once you are on a schedule.')"
    :action-label="t('dashboard.allShifts', 'See my shifts')"
    :to="links.shifts()"
  />
  <div
    v-else
    :class="[surfaceClass, 'flex h-full flex-col gap-4 p-4']"
  >
    <!-- Offline or a failed refresh: the last data stays, with a quiet note. -->
    <StaleDataNotice
      :error="error"
      :refresh="refresh"
    />
    <div class="flex items-start gap-4">
      <!-- A calendar leaf: the month over the day. -->
      <div
        :class="[running ? 'bg-success/10 ring-success/25 text-success' : 'bg-primary/10 ring-primary/25 text-primary', 'flex w-14 shrink-0 flex-col items-center rounded-lg py-1.5 ring ring-inset']"
        aria-hidden="true"
      >
        <span class="text-xs font-medium uppercase">{{ leaf(next.shift.startsAt, 'month') }}</span>
        <span class="text-highlighted text-2xl leading-tight font-semibold tabular-nums">{{ leaf(next.shift.startsAt, 'day') }}</span>
      </div>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-highlighted text-base font-semibold">{{ format.range(next.shift.startsAt, next.shift.endsAt) }}</span>
          <UBadge
            v-if="running"
            color="success"
            variant="subtle"
            icon="i-lucide-radio"
            :label="t('dashboard.nextRunning', 'On now')"
          />
        </div>
        <span class="text-default flex min-w-0 items-center gap-1.5 text-sm">
          <UIcon
            name="i-lucide-users"
            class="text-muted size-4 shrink-0"
          />
          <span class="truncate">{{ tr(next.teamName) }}<template v-if="next.roleName"> · {{ tr(next.roleName) }}</template></span>
        </span>
        <span class="text-muted flex min-w-0 items-center gap-1.5 text-xs">
          <UIcon
            name="i-lucide-map-pin"
            class="size-3.5 shrink-0"
          />
          <span class="truncate">{{ tr(next.operationName) }}<template v-if="next.shift.location?.name"> · {{ tr(next.shift.location.name) }}</template></span>
        </span>
      </div>
    </div>
    <div class="mt-auto">
      <UButton
        :to="links.shift(next.assignment.id)"
        icon="i-lucide-qr-code"
        trailing-icon="i-lucide-arrow-right"
        :label="t('dashboard.nextPass', 'Open shift and pass')"
      />
    </div>
  </div>
</template>
