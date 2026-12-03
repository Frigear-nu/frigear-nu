<script setup lang="ts">
import { computed, useFormat, useLocaleLink, useMenu, useModuleT, useState, useWidgets } from '#imports'

defineOptions({ name: 'AdminDashboardAreasPage' })

const t = useModuleT('admin')
const { localize } = useLocaleLink()
// Today's date above the title, in the app's time zone (`useFormat`); the server's text is kept, so hydration matches.
const format = useFormat()
const today = useState('admin-dashboard-today', () => format.date(new Date(), { dateStyle: 'full' }))
// Shortcuts to the Manage and Settings pages; the Overview group only holds this dashboard.
const { data: menu } = await useMenu('admin.nav.*')
const items = computed(() => (menu.value ?? []).filter(item => item.group !== 'nav.overview' && item.id !== 'admin-dashboard'))

// The dashboard without `@frigear-nu/dashboard`. Modules fill three areas: the stat row, the main column and the narrow
// side column (see `extendAdminDashboard`). Each `WidgetArea` below reads its area under the same `useAsyncData` key, so
// the areas are resolved once.
const [{ data: top }, { data: main }, { data: side }] = await Promise.all([
  useWidgets('admin.dashboard.top'),
  useWidgets('admin.dashboard'),
  useWidgets('admin.dashboard.side'),
])
const hasWidgets = computed(() => !!(top.value?.length || main.value?.length || side.value?.length))
const stack = 'flex flex-col gap-4'
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading
      :breadcrumb="today"
      :title="t('dashboard.title', 'Dashboard')"
      :description="t('dashboard.description', 'What needs you, the numbers that matter and the latest activity.')"
    />

    <template v-if="hasWidgets">
      <WidgetArea name="admin.dashboard.top" />
      <div class="grid gap-4 lg:grid-cols-3">
        <WidgetArea
          name="admin.dashboard"
          :grid-class="`${stack} ${side?.length ? 'lg:col-span-2' : 'lg:col-span-3'}`"
        />
        <WidgetArea
          name="admin.dashboard.side"
          :grid-class="stack"
        />
      </div>
    </template>

    <template v-else>
      <UPageGrid
        v-if="items.length"
        class="lg:grid-cols-3"
      >
        <UPageCard
          v-for="item in items"
          :key="item.id"
          :title="item.label"
          :description="item.description"
          :icon="item.icon"
          :to="item.to && !item.external ? localize(item.to) : item.to"
          variant="subtle"
          :ui="{
            container: 'gap-y-1.5',
            wrapper: 'items-start',
            leading: 'p-2.5 rounded-full bg-primary/10 ring ring-inset ring-primary/25 flex-col',
          }"
        />
      </UPageGrid>
      <UEmpty
        v-else
        icon="i-lucide-layout-dashboard"
        :title="t('dashboard.empty', 'Nothing here yet. Modules add their admin pages and widgets automatically.')"
        variant="naked"
      />
    </template>
  </div>
</template>
