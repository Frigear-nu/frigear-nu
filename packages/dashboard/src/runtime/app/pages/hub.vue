<script setup lang="ts">
import { computed, onMounted, ref, useDashboardNav, useFormat, useLocaleLink, useModuleT, useRuntimeConfig, useState } from '#imports'
import { useUserSession } from '#dashboard/optional'
import { HUB_DEFAULTS } from '../../shared/hub'

// The signed-in hub (`dashboard.settings.pages.home`): a greeting with today's date, a row of shortcut tiles to the areas
// of the `dashboard` menu, and the `settings.home.dashboard` dashboard, the user's own, below them.
defineOptions({ name: 'DashboardHubPage' })

const t = useModuleT('dashboard')
const format = useFormat()
const { localize } = useLocaleLink()
// Set by the module with the page (`resolveHub`, the same name `extendHubDashboard` adds items to).
const name = useRuntimeConfig().public.dashboard?.homeDashboard || HUB_DEFAULTS.dashboard
const session = typeof useUserSession === 'function' ? useUserSession() : undefined
const { shortcuts } = await useDashboardNav()

// The dashboard's edit mode, started from a small button in the heading instead of a row of its own above the grid.
const editing = ref(false)
const dashboard = ref<{ canEdit: boolean } | null>(null)

const firstName = computed(() => {
  const user = session?.user.value as { name?: string | null } | null | undefined
  return user?.name?.trim().split(/\s+/)[0] || ''
})

// "Now", and its hour in the app's time zone, taken once where the page first renders and handed to the client, so the
// greeting and the date never differ between the server and the browser.
// Refreshed once mounted, for a tab left open since another visit to the hub (the text only changes when the day or the
// part of the day did).
function readNow() {
  const now = Date.now()
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', ...(format.timeZone ? { timeZone: format.timeZone } : {}) }).format(now))
  return { now, hour: Number.isFinite(hour) ? hour : 12 }
}
const today = useState('dashboard:hub:today', readNow)
onMounted(() => {
  today.value = readNow()
})
const date = computed(() => format.date(today.value.now, { dateStyle: 'full' }))
// Balanced shortcut rows: as few rows as the width allows (at most 3, 4 or 6 tiles to a row, from narrow to wide), with
// the tiles spread evenly over them, so no row ends with a lone tile.
const balanced = (max: number) => {
  const count = shortcuts.value.length
  return Math.max(1, Math.ceil(count / Math.ceil(count / max)))
}
const shortcutColumns = computed(() => ({
  '--shortcuts-sm': balanced(3),
  '--shortcuts-md': balanced(4),
  '--shortcuts-lg': balanced(6),
}))

const greeting = computed(() => {
  if (!firstName.value) return t('hub.title', 'Your dashboard')
  const { hour } = today.value
  if (hour >= 5 && hour < 12) return t('hub.greetingMorning', 'Good morning, {name}', { name: firstName.value })
  if (hour >= 12 && hour < 18) return t('hub.greetingAfternoon', 'Good afternoon, {name}', { name: firstName.value })
  return t('hub.greetingEvening', 'Good evening, {name}', { name: firstName.value })
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <PageHeading
      :breadcrumb="date"
      :title="greeting"
      :description="t('hub.description', 'Your shortcuts and what is happening.')"
    >
      <template
        v-if="(dashboard?.canEdit ?? true) && !editing"
        #actions
      >
        <TooltipButton
          color="neutral"
          variant="outline"
          icon="i-lucide-settings-2"
          :label="t('edit.start', 'Customise dashboard')"
          :tooltip="t('edit.startHint', 'Move, resize and hide the items below')"
          data-dashboard-edit
          @click="editing = true"
        />
      </template>
    </PageHeading>

    <!-- Shortcuts to the hub's areas (the same as its navigation): compact tiles, the icon over the label, in balanced rows
         (`shortcutColumns`) of the width of the page's column. Secondary to the dashboard below. -->
    <div
      v-if="shortcuts.length"
      class="@container"
    >
      <nav
        :aria-label="t('hub.shortcuts', 'Shortcuts')"
        class="grid grid-cols-[repeat(var(--shortcuts-sm),minmax(0,1fr))] gap-3 @md:grid-cols-[repeat(var(--shortcuts-md),minmax(0,1fr))] @xl:grid-cols-[repeat(var(--shortcuts-lg),minmax(0,1fr))]"
        :style="shortcutColumns"
        data-dashboard-shortcuts
      >
        <NuxtLink
          v-for="item in shortcuts"
          :key="item.id"
          :to="item.external ? item.to : localize(item.to)"
          :external="item.external"
          :target="item.external ? '_blank' : undefined"
          class="group bg-elevated/50 ring-default hover:bg-elevated hover:ring-accented focus-visible:outline-primary relative flex min-w-0 flex-col items-center gap-1.5 rounded-lg px-2 py-2.5 text-center ring transition-colors focus-visible:outline-2"
          data-dashboard-shortcut
        >
          <span class="bg-primary/10 text-primary ring-primary/20 group-hover:bg-primary group-hover:text-inverted flex size-9 shrink-0 items-center justify-center rounded-lg ring ring-inset transition-colors">
            <UIcon
              :name="item.icon || 'i-lucide-circle-dot'"
              class="size-[1.125rem]"
            />
          </span>
          <span class="text-highlighted w-full truncate text-sm font-medium">{{ item.label }}</span>
          <UIcon
            v-if="item.external"
            name="i-lucide-arrow-up-right"
            class="text-dimmed group-hover:text-muted absolute end-2 top-2 size-3.5 transition-colors"
          />
        </NuxtLink>
      </nav>
    </div>

    <!-- An empty dashboard: the hub's own empty state when there are no shortcuts either, else nothing below them. -->
    <Dashboard
      ref="dashboard"
      v-model:editing="editing"
      :name="name"
      :edit-button="false"
      :empty-state="!shortcuts.length"
    >
      <template #empty>
        <UEmpty
          icon="i-lucide-layout-dashboard"
          :title="t('hub.empty.title', 'Nothing here yet')"
          :description="t('hub.empty.description', 'Shortcuts and overviews appear here as your organisation turns on more features.')"
          variant="naked"
        />
      </template>
    </Dashboard>
  </div>
</template>
