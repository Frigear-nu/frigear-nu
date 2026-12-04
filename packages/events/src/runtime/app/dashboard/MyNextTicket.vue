<script setup lang="ts">
import type { TicketDto } from '../../../types'
import { computed, surfaceClass, useAction, useDashboardItem, useEventLinks, useEventsTranslate, useFormat, useModuleT, useMyTickets, watchEffect } from '#imports'

defineOptions({ name: 'EventsMyNextTicketItem' })

// "My next ticket" (`events.next-ticket`) on the signed-in hub: the soonest event the person holds a paid or pending
// ticket for, with its date, the ticket type and a button to the ticket (its QR code is on the tickets page) or to pay.
// With no ticket for an upcoming event the item leaves the dashboard (`empty`, and the item is `optional`). Shares the
// request and cache of the tickets page (`useMyTickets()`).
const t = useModuleT('events')
const tr = useEventsTranslate()
const format = useFormat()
const links = useEventLinks()
const item = useDashboardItem()
const { tickets, loading, error, refresh, pay } = useMyTickets()
const { run, busy: paying } = useAction()

// An event counts as upcoming until 12 hours after it starts (a ticket has no end time), so tonight's ticket stays.
const GRACE_MS = 12 * 60 * 60 * 1000
const upcoming = computed(() => {
  const now = Date.now()
  return tickets.value
    .filter(ticket => (ticket.status === 'paid' || ticket.status === 'pending') && Date.parse(ticket.startsAt) + GRACE_MS > now)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
})
const next = computed<TicketDto | undefined>(() => upcoming.value[0])
const more = computed(() => Math.max(0, upcoming.value.length - 1))

const sources = {
  loading: () => loading.value && !tickets.value.length,
  error: () => tickets.value.length ? null : error.value,
  empty: () => !loading.value && !error.value && !next.value,
  link: { to: links.tickets(), label: t('dashboard.allTickets', 'All tickets') },
  showLink: () => !!next.value,
}
// `bind` lets the server render the item's final state; an older `@frigear-nu/dashboard` has only the refs (and the
// oldest neither `empty` nor `link`).
if (item.bind) item.bind(sources)
else watchEffect(() => {
  item.loading.value = sources.loading()
  item.error.value = sources.error()
  if (item.empty) item.empty.value = sources.empty()
  if (item.link) item.link.value = sources.showLink() ? sources.link : null
})
item.onRefresh(refresh)

const month = computed(() => next.value ? format.date(next.value.startsAt, { month: 'short', dateStyle: undefined }) : '')
const day = computed(() => next.value ? format.date(next.value.startsAt, { day: 'numeric', dateStyle: undefined }) : '')
const when = computed(() => next.value ? format.dateTime(next.value.startsAt, { dateStyle: 'full', timeStyle: 'short' }) : '')
const started = computed(() => !!next.value && Date.parse(next.value.startsAt) <= Date.now())
const daysAway = computed(() => next.value ? Math.max(0, Math.round((Date.parse(next.value.startsAt) - Date.now()) / 86_400_000)) : 0)
const countdown = computed(() => {
  if (started.value || daysAway.value === 0) return t('dashboard.ticketToday', 'Today')
  if (daysAway.value === 1) return t('dashboard.ticketTomorrow', 'Tomorrow')
  return t('dashboard.ticketInDays', 'In {count} days', { count: daysAway.value })
})
function payNext() {
  const ticket = next.value
  if (ticket) return run(() => pay(ticket.id))
}

const details = computed(() => next.value
  ? [next.value.ticketTypeName, ...next.value.addons.map(addon => addon.label)].map(value => tr(value)).filter(Boolean).join(' · ')
  : '')
</script>

<template>
  <section
    v-if="next"
    :class="[surfaceClass, 'flex h-full flex-col gap-4 p-4']"
    data-events-next-ticket
  >
    <div class="flex items-start gap-4">
      <!-- A calendar leaf: the month over the day. -->
      <div
        class="bg-primary/10 ring-primary/25 text-primary flex w-14 shrink-0 flex-col items-center rounded-lg py-1.5 ring ring-inset"
        aria-hidden="true"
      >
        <span class="text-xs font-medium uppercase">{{ month }}</span>
        <span class="text-highlighted text-2xl leading-tight font-semibold tabular-nums">{{ day }}</span>
      </div>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div class="flex flex-wrap items-center gap-2">
          <NuxtLink
            :to="links.event(next.eventSlug)"
            class="text-highlighted truncate text-base font-semibold hover:underline"
          >
            {{ tr(next.eventName) }}
          </NuxtLink>
          <UBadge
            :color="started || daysAway <= 1 ? 'success' : 'neutral'"
            variant="subtle"
            size="sm"
            :label="countdown"
          />
        </div>
        <span class="text-default text-sm">{{ when }}</span>
        <span
          v-if="details"
          class="text-muted truncate text-xs"
        >{{ details }}</span>
      </div>
    </div>

    <UAlert
      v-if="next.status === 'pending'"
      color="warning"
      variant="subtle"
      icon="i-lucide-credit-card"
      :title="t('dashboard.ticketUnpaid', 'This ticket is not paid yet')"
      :description="t('dashboard.ticketUnpaidHint', 'Pay for it to keep your place.')"
    />

    <div class="mt-auto flex flex-wrap items-center gap-2">
      <UButton
        v-if="next.status === 'pending'"
        icon="i-lucide-credit-card"
        :label="t('dashboard.payTicket', 'Pay for the ticket')"
        :loading="paying"
        @click="payNext"
      />
      <UButton
        v-else
        :to="links.tickets()"
        icon="i-lucide-qr-code"
        trailing-icon="i-lucide-arrow-right"
        :label="t('dashboard.showTicket', 'Show my ticket')"
      />
      <span
        v-if="more"
        class="text-muted text-xs"
      >{{ t('dashboard.moreTickets', '{count} more upcoming', { count: more }) }}</span>
    </div>
  </section>
</template>
