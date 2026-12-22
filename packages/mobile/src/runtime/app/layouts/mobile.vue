<script setup lang="ts">
import { computed } from '#imports'
import MobileHeader from '../components/MobileHeader.vue'
import MobileSidebar from '../components/MobileSidebar.vue'
import MobileTabBar from '../components/MobileTabBar.vue'
import { useMobileChrome } from '../composables/useMobileChrome'
import { usePageLoading } from '../utils/state'

/**
 * The app shell: `MobileHeader`, the page, `MobileTabBar`, or `MobileSidebar` in a wide window. With the native bars (iPhone) the page is padded by their
 * size instead. A `mobile` layout of the app replaces this one. Slots: `header-trailing`, `default`.
 *
 * `<main>` has the page's side padding, the same as `MobileHeader`'s. Pages and area layouts made for a website bring a
 * `UContainer` with its own: inside the shell it has none, so their content lines up with the header. The same goes for
 * the space `AreaNavLayout` puts above and below its content.
 *
 * While a page loads slowly, a skeleton takes the place of the old page (hidden in `mobile.css`, still mounted).
 */
const { native, state } = useMobileChrome()
const loading = usePageLoading()
const theme = { container: { base: 'px-0 sm:px-0 lg:px-0' } }
// Under the native navbar, or with no header at all, the page clears the top inset itself.
const padTop = computed(() => native.value || !state.value.header.visible)
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-default ps-(--mobile-sidebar-width)">
    <MobileSidebar />
    <MobileHeader>
      <template #trailing>
        <slot name="header-trailing" />
      </template>
    </MobileHeader>
    <main
      class="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-4 [--area-nav-padding:0px] pb-[calc(var(--mobile-inset-bottom)+1rem)]"
      :class="padTop ? 'pt-[calc(var(--mobile-inset-top)+1rem)]' : 'pt-4'"
      :aria-busy="loading || undefined"
      :data-mobile-page-loading="loading ? '' : undefined"
    >
      <div
        v-if="loading"
        class="mobile-page-skeleton flex flex-col gap-4"
      >
        <USkeleton class="h-7 w-1/2" />
        <USkeleton class="h-4 w-3/4" />
        <USkeleton class="h-32 w-full rounded-lg" />
        <USkeleton class="h-32 w-full rounded-lg" />
      </div>
      <UTheme :ui="theme">
        <slot />
      </UTheme>
    </main>
    <MobileTabBar />
  </div>
</template>
