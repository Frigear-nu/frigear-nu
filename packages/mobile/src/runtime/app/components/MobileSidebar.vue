<script setup lang="ts">
import { useRuntimeConfig } from '#imports'
import type { MobileTab } from '../../../types'
import { useMobileChrome } from '../composables/useMobileChrome'
import { useMobileTabs } from '../composables/useMobileTabs'

/** The tabs as a sidebar, in place of `MobileTabBar` in a wide window (iPad, Mac, browsers). It stays while an overlay is open. */
const { state } = useMobileChrome()
const { label } = useMobileTabs()
const { appName } = useRuntimeConfig().public.mobile
const active = (tab: MobileTab) => state.value.activeTab?.id === tab.id
</script>

<template>
  <nav
    v-if="state.sidebar.visible"
    class="fixed inset-y-0 start-0 z-10 hidden w-(--mobile-sidebar-width) flex-col gap-1 overflow-y-auto border-e border-default bg-elevated/50 ps-[calc(env(safe-area-inset-left)+0.75rem)] pe-3 pt-[calc(var(--mobile-inset-top)+1.125rem)] pb-[calc(env(safe-area-inset-bottom)+0.75rem)] lg:flex"
    :aria-label="appName"
    data-mobile-sidebar
  >
    <p class="truncate px-2.5 pb-3 text-lg font-semibold text-highlighted">
      {{ appName }}
    </p>
    <NuxtLink
      v-for="tab in state.tabs"
      :key="tab.id"
      :to="tab.to"
      class="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary"
      :class="active(tab) ? 'bg-primary/10 text-primary' : 'text-muted hover:bg-elevated hover:text-highlighted active:bg-accented'"
      :aria-current="active(tab) ? 'page' : undefined"
    >
      <UIcon
        :name="active(tab) ? (tab.activeIcon ?? tab.icon) : tab.icon"
        class="size-5 shrink-0"
      />
      <span class="truncate">{{ label(tab) }}</span>
    </NuxtLink>
  </nav>
</template>
