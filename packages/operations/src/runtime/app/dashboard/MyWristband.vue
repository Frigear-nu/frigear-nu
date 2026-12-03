<script setup lang="ts">
import { operationsApi } from '../../utils/api'
import type { MyOperationWristbandDto } from '../../../types'
import { computed, surfaceClass, useDashboardItem, useFormat, useLazyFetch, useModuleT, useOperationsTranslate, watchEffect } from '#imports'

defineOptions({ name: 'OperationsMyWristbandItem' })

// "My wristband" (`operations.wristband`) on `crew.home`: the band the person wears at each operation that is not
// archived, with its number and the last 4 characters of the chip. With no band the item leaves the dashboard (`empty`).
const t = useModuleT('operations')
const tr = useOperationsTranslate()
const format = useFormat()
const item = useDashboardItem()

const { data, status, error, refresh } = useLazyFetch<MyOperationWristbandDto[]>(operationsApi.me.wristbands, {
  key: 'operations:dashboard:wristbands',
  default: () => [],
  onResponseError: () => {},
})
const bands = computed(() => data.value ?? [])
const loading = computed(() => status.value === 'pending' && !bands.value.length)

const sources = {
  loading: () => loading.value,
  error: () => bands.value.length ? null : error.value,
  empty: () => !loading.value && !error.value && !bands.value.length,
}
// `bind` lets the server render the item's final state; an older `@frigear-nu/dashboard` has only the refs (and the
// oldest no `empty`: it shows the title over nothing).
if (item.bind) item.bind(sources)
else watchEffect(() => {
  item.loading.value = sources.loading()
  item.error.value = sources.error()
  if (item.empty) item.empty.value = sources.empty()
})
item.onRefresh(refresh)

const when = (band: MyOperationWristbandDto) => band.operation.endsAt
  ? format.dateRange(band.operation.startsAt, band.operation.endsAt, { dateStyle: 'medium' })
  : format.date(band.operation.startsAt)
</script>

<template>
  <ul
    v-if="bands.length"
    :class="[surfaceClass, 'divide-default h-full divide-y px-4 text-sm [&>li]:py-3']"
    data-operations-wristband
  >
    <li
      v-for="band in bands"
      :key="band.id"
      class="flex items-center gap-3"
    >
      <span
        class="bg-primary/10 ring-primary/25 text-primary flex size-9 shrink-0 items-center justify-center rounded-full ring ring-inset"
        aria-hidden="true"
      >
        <UIcon
          name="i-lucide-ticket"
          class="size-4"
        />
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="text-highlighted truncate font-medium">{{ tr(band.operation.name) }}</span>
        <span class="text-muted text-xs">{{ when(band) }}</span>
      </div>
      <div class="flex flex-col items-end gap-0.5">
        <span
          class="text-highlighted font-mono text-base font-semibold tabular-nums"
          :aria-label="t('wristbands.numberLabel', 'Wristband number {number}', { number: band.number })"
        >{{ band.number }}</span>
        <span
          v-if="band.nfcUidLast4"
          class="text-muted font-mono text-xs"
        >{{ t('wristbands.nfcEnding', 'Chip …{last4}', { last4: band.nfcUidLast4 }) }}</span>
      </div>
    </li>
  </ul>
</template>
