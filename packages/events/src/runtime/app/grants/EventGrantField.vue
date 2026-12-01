<script setup lang="ts">
import { computed, ref, useFetch, useModuleT } from '#imports'
import { eventsApi } from '../../utils/api'
import { useEventsTranslate } from '../composables/useEvents'
import type { AdminEventDetailDto, AdminEventDto, EventGrant, EventGrantStatus } from '../../../types'

defineOptions({ name: 'EventGrantField' })

// The field of the `event` grant kind in `<GrantsEditor>`: the holders of a paid ticket to one event, all of them or
// those checked in (or not), of every ticket type or some. The options come from the staff routes (`events:manage`), so
// only event managers can pick an event: anyone else gets empty lists, and a stored grant keeps its ids. The latest 100
// events are listed, newest first, and searching asks the server.
defineProps<{ disabled?: boolean }>()
const model = defineModel<EventGrant>({ required: true })
const t = useModuleT('events')
const tr = useEventsTranslate()
const search = ref('')

const { data: events, status: eventsStatus } = useFetch<{ items: AdminEventDto[] }>(eventsApi.admin.events, {
  key: 'events:grant-options',
  query: computed(() => ({ pageSize: 100, ...(search.value.trim() ? { q: search.value.trim() } : {}) })),
  server: false,
  lazy: true,
  default: () => ({ items: [] }),
})
// The chosen event's ticket types, for narrowing the grant to some of them.
const { data: detail } = useFetch<AdminEventDetailDto | null>(() => model.value.eventId ? eventsApi.admin.event(model.value.eventId) : '', {
  key: computed(() => `events:grant-event:${model.value.eventId}`),
  immediate: !!model.value.eventId,
  watch: [() => model.value.eventId],
  server: false,
  lazy: true,
  default: () => null,
})

// A stored event that is not listed (deleted, or past the first 100) stays selectable by its id.
const eventItems = computed(() => {
  const known = (events.value?.items ?? []).map(event => ({ label: tr(event.name), value: event.id }))
  const current = model.value.eventId
  return current && !known.some(item => item.value === current) ? [...known, { label: detail.value ? tr(detail.value.name) : current, value: current }] : known
})
const statusItems = computed(() => [
  { label: t('grants.statuses.paid', 'Every ticket holder'), value: 'paid' },
  { label: t('grants.statuses.checkedIn', 'Checked in'), value: 'checked-in' },
  { label: t('grants.statuses.notCheckedIn', 'Not checked in'), value: 'not-checked-in' },
])
const ticketTypeItems = computed(() => (detail.value?.ticketTypes ?? []).map(type => ({ label: tr(type.name), value: type.id })))

const setEvent = (eventId: string) => {
  model.value = { kind: 'event', eventId, ...(model.value.status ? { status: model.value.status } : {}) }
}
const setStatus = (status: EventGrantStatus) => {
  const { status: _previous, ...rest } = model.value
  model.value = status === 'paid' ? rest : { ...rest, status }
}
const setTicketTypes = (ids: string[]) => {
  const { ticketTypeIds: _previous, ...rest } = model.value
  model.value = ids.length ? { ...rest, ticketTypeIds: ids } : rest
}
</script>

<template>
  <div class="flex flex-col gap-2 sm:flex-row">
    <USelectMenu
      v-model:search-term="search"
      :model-value="model.eventId"
      :items="eventItems"
      value-key="value"
      ignore-filter
      :loading="eventsStatus === 'pending'"
      class="w-full"
      :disabled="disabled"
      :placeholder="t('grants.choose', 'Choose an event')"
      :search-input="{ placeholder: t('grants.search', 'Search events') }"
      @update:model-value="(value: string) => setEvent(value)"
    />
    <USelect
      :model-value="model.status ?? 'paid'"
      :items="statusItems"
      value-key="value"
      class="w-full sm:w-48"
      :disabled="disabled"
      :aria-label="t('grants.status', 'Which ticket holders')"
      @update:model-value="(value: string) => setStatus(value as EventGrantStatus)"
    />
    <USelectMenu
      :model-value="model.ticketTypeIds ?? []"
      :items="ticketTypeItems"
      value-key="value"
      multiple
      class="w-full"
      :disabled="disabled || !model.eventId"
      :placeholder="t('grants.allTicketTypes', 'Every ticket type')"
      @update:model-value="(value: string[]) => setTicketTypes(value)"
    />
  </div>
</template>
