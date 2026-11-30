<script setup lang="ts">
import { computed, ref, useDashboardNav, useLocaleLink, useModuleT, useRuntimeConfig } from '#imports'
import { useUserSession } from '#dashboard/optional'
import { HUB_DEFAULTS } from '../../shared/hub'

// The signed-in hub (`dashboard.settings.pages.home`): a greeting, a compact row of shortcuts to the areas of the
// `dashboard` menu, and the `settings.home.dashboard` dashboard, the user's own, below them.
defineOptions({ name: 'DashboardHubPage' })

const t = useModuleT('dashboard')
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
</script>

<template>
  <div class="flex flex-col gap-4">
    <PageHeading
      :title="firstName ? t('hub.greeting', 'Hi {name}', { name: firstName }) : t('hub.title', 'Your dashboard')"
      :description="t('hub.description', 'Your shortcuts and what is happening.')"
    >
      <template
        v-if="dashboard?.canEdit && !editing"
        #actions
      >
        <UTooltip :text="t('edit.start', 'Customise dashboard')">
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-settings-2"
            :aria-label="t('edit.start', 'Customise dashboard')"
            data-dashboard-edit
            @click="editing = true"
          />
        </UTooltip>
      </template>
    </PageHeading>

    <!-- Shortcuts to the hub's areas (the same as its navigation): one compact row, secondary to the dashboard below. -->
    <div
      v-if="shortcuts.length"
      class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
      data-dashboard-shortcuts
    >
      <UPageCard
        v-for="item in shortcuts"
        :key="item.id"
        :title="item.label"
        :icon="item.icon"
        :to="item.external ? item.to : localize(item.to)"
        variant="subtle"
        :ui="{
          container: 'p-3 sm:p-3 lg:flex',
          wrapper: 'min-w-0 flex-row items-center gap-3',
          leading: 'mb-0 p-1.5 rounded-full bg-primary/10 ring ring-inset ring-primary/25',
          leadingIcon: 'size-4',
          body: 'min-w-0',
          title: 'truncate text-sm',
        }"
      />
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
