<script setup lang="ts">
import { computed, ref, useFormat, useLocaleLink, useMenu, useModuleT, useState } from '#imports'

// The admin dashboard with `@frigear-nu/dashboard` installed: the dashboard `admin`, which modules fill through
// `extendAdminDashboard`, packed to the widgets' sizes and laid out per user.
defineOptions({ name: 'AdminDashboardPage' })

const t = useModuleT('admin')
// The edit button's label is Dashboard's own.
const td = useModuleT('dashboard')
const { localize } = useLocaleLink()
// Today's date above the title, in the app's time zone (`useFormat`); the server's text is kept, so hydration matches.
const format = useFormat()
const today = useState('admin-dashboard-today', () => format.date(new Date(), { dateStyle: 'full' }))
// Shortcuts to the Manage and Settings pages when no module adds a widget; the Overview group only holds this dashboard.
const { data: menu } = await useMenu('admin.nav.*')
const items = computed(() => (menu.value ?? []).filter(item => item.group !== 'nav.overview' && item.id !== 'admin-dashboard'))

// The dashboard's edit mode, started from a small button in the heading instead of a row of its own above the grid.
const editing = ref(false)
const dashboard = ref<{ canEdit: boolean } | null>(null)
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading
      :breadcrumb="today"
      :title="t('dashboard.title', 'Dashboard')"
      :description="t('dashboard.description', 'What needs you, the numbers that matter and the latest activity.')"
    >
      <template
        v-if="(dashboard?.canEdit ?? true) && !editing"
        #actions
      >
        <TooltipButton
          color="neutral"
          variant="outline"
          icon="i-lucide-settings-2"
          :label="td('edit.start', 'Customise dashboard')"
          :tooltip="td('edit.startHint', 'Move, resize and hide the items below')"
          data-dashboard-edit
          @click="editing = true"
        />
      </template>
    </PageHeading>

    <Dashboard
      ref="dashboard"
      v-model:editing="editing"
      name="admin"
      :edit-button="false"
    >
      <template #empty>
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
    </Dashboard>
  </div>
</template>
