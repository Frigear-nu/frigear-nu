<script setup lang="ts">
import { computed, provide } from '#imports'
import { findActiveTab } from '../../shared/tabs'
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
 * The tabs are the navigation: `AreaNavLayout` leaves out its left column, and its section switcher when the tabs lead
 * everywhere. In a wide window a page with a heading of its own needs no title bar above it either (`mobile.css`).
 *
 * While a page loads slowly, a skeleton takes the place of the old page (hidden in `mobile.css`, still mounted).
 */
const { native, state } = useMobileChrome()
const loading = usePageLoading()
const theme = { container: { base: 'px-0 sm:px-0 lg:px-0' } }
// `AREA_SHELL` of @frigear-nu/ui (not a dependency of this module): which sections of an area a tab leads
// to already.
provide(Symbol.for('frigear-nu:area-shell'), {
  reaches(link: { to?: unknown }) {
    const path = typeof link.to === 'string' ? link.to.split(/[?#]/)[0] : undefined
    return !!path && !!findActiveTab(state.value.tabs, path)
  },
})
// Under the native navbar, or with no header at all, the page clears the top inset itself.
const padTop = computed(() => native.value || !state.value.header.visible)
</script>

<template>
  <div
    class="flex min-h-dvh flex-col bg-default ps-(--mobile-sidebar-width)"
    data-mobile-shell
  >
    <MobileSidebar />
    <MobileHeader>
      <template
        v-if="$slots['header-trailing']"
        #trailing
      >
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
