<script setup lang="ts">
import { crewApi } from '../../utils/api'
import { CREW_ME_KEY, CREW_STATUS_LABELS } from '../../utils/status'
import type { CrewStatus, MyCrewDto } from '../../../types'
import { computed, iconTintClass, surfaceClass, useCachedFetch, useCrewLinks, useCrewTranslate, useDashboardItem, useModuleT, watchEffect } from '#imports'

defineOptions({ name: 'CrewStatusItem' })

// The `crew.status` item of the `crew.home` dashboard: where the person applied or works, with the status of each, and a
// link to `/crew/status`. `GET /api/crew/me` lists every status, withdrawn ones too.
const t = useModuleT('crew')
const tr = useCrewTranslate()
const links = useCrewLinks()

// Shared with the My crew tab: the last response shows at once (also after a restart of the mobile app) while every
// mount asks again in the background (`ttl: 0`).
const { data, error, loading, refresh } = useCachedFetch<MyCrewDto[]>(crewApi.me.crew, {
  key: CREW_ME_KEY,
  ttl: 0,
  lazy: true,
  onResponseError: () => {},
})

// What is still going on first; people who withdrew or were rejected only show when nothing else does.
const entries = computed(() => {
  const all = data.value ?? []
  const open = all.filter(entry => entry.crewStatus !== 'withdrawn' && entry.crewStatus !== 'rejected')
  return (open.length ? open : all).slice(0, 4)
})

// "My crew" in the item's header, next to the title. `link` is newer than `useDashboardItem()`: an older
// `@frigear-nu/dashboard` has none, and the card keeps its own link at the bottom then. `bind` (newer still) lets the
// server render the link too.
const item = useDashboardItem()
const headerLink = computed(() => !!item.link)
const statusLink = { to: links.status(), label: t('dashboard.statusLink', 'My crew') }
if (item.bind) item.bind({ link: statusLink, showLink: () => entries.value.length > 0 })
else watchEffect(() => {
  if (item.link) item.link.value = entries.value.length ? statusLink : null
})

const label = (value: CrewStatus) => t(`admin.statuses.${value}`, CREW_STATUS_LABELS[value])
const statusIcon = (value: CrewStatus) => ({ approved: 'i-lucide-check', applied: 'i-lucide-hourglass', waitlisted: 'i-lucide-list-ordered', rejected: 'i-lucide-x', withdrawn: 'i-lucide-undo-2' } as const)[value]
const tint = (value: CrewStatus) => iconTintClass(color(value))
const color = (value: CrewStatus) => ({ approved: 'success', applied: 'info', waitlisted: 'neutral', rejected: 'error', withdrawn: 'neutral' } as const)[value]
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
      <USkeleton class="size-9 shrink-0 rounded-full" />
      <div class="flex flex-1 flex-col gap-2">
        <USkeleton class="h-4 w-1/2" />
        <USkeleton class="h-3 w-1/3" />
      </div>
    </div>
  </div>
  <div
    v-else-if="error && !data?.length"
    :class="[surfaceClass, 'text-error h-full p-4 text-sm']"
  >
    {{ t('dashboard.statusFailed', 'Could not load your crew status.') }}
  </div>
  <EmptyCard
    v-else-if="!entries.length"
    icon="i-lucide-hand-heart"
    :title="t('dashboard.statusEmpty', 'You have not applied yet')"
    :description="t('dashboard.statusEmptyDescription', 'When you apply to an operation, it shows up here.')"
  />
  <div
    v-else
    :class="[surfaceClass, 'flex h-full flex-col']"
  >
    <!-- Offline or a failed refresh: the last data stays, with a quiet note. -->
    <StaleDataNotice
      :error="error"
      :refresh="refresh"
      class="px-4 pt-2.5"
    />
    <ul class="divide-default flex-1 divide-y px-4 text-sm [&>li]:py-2.5">
      <li
        v-for="entry in entries"
        :key="entry.operationId"
        class="flex items-center gap-3"
      >
        <span
          :class="[tint(entry.crewStatus), 'flex size-9 shrink-0 items-center justify-center rounded-full ring ring-inset']"
          aria-hidden="true"
        >
          <UIcon
            :name="statusIcon(entry.crewStatus)"
            class="size-4"
          />
        </span>
        <div class="flex min-w-0 flex-1 flex-col">
          <span class="text-highlighted truncate font-medium">{{ tr(entry.operationName) }}</span>
          <span class="text-muted truncate text-xs">{{ tr(entry.teamName) }} · {{ tr(entry.roleLabel) }}</span>
        </div>
        <UBadge
          :color="color(entry.crewStatus)"
          variant="subtle"
          :label="label(entry.crewStatus)"
        />
      </li>
    </ul>
    <div
      v-if="!headerLink"
      class="border-default border-t px-4 py-2.5"
    >
      <UButton
        :to="links.status()"
        variant="link"
        color="neutral"
        size="xs"
        class="p-0"
        trailing-icon="i-lucide-arrow-right"
        :label="t('dashboard.statusLink', 'My crew')"
      />
    </div>
  </div>
</template>
