<script setup lang="ts">
import type { AvatarProps, NavigationMenuItem } from '@nuxt/ui'
import { computed, inject, useUiT } from '#imports'
import { AREA_SHELL } from '../../shared/area-shell'

/**
 * The body of a signed-in area inside the public site (the account area, the dashboard hub): a grid at the site's
 * container width, so its edges line up with the header and footer (no second, narrower box inside the container), with
 * a sticky left column (an optional user block and the area's vertical navigation) on wide screens, and a
 * `PageSectionSwitcher` above the content on narrow screens. A layout wraps it in the host's `default` layout and passes
 * `links` ready for `UNavigationMenu` (`useNavLinks`). Pages render their own heading. A host layout that pads the page
 * itself sets `--area-nav-padding` to `0px`.
 *
 * Inside an app shell that has a sidebar of its own (the `mobile` layout of `@frigear-nu/mobile` provides `AREA_SHELL`) there
 * is no left column, and no section navigation at all when every section is a tab of the shell or a page below one (opened from
 * there). Otherwise the sections are tabs above the content on wide screens.
 */
const props = defineProps<{
  links: NavigationMenuItem[]
  /** The signed-in user shown above the navigation. The `aside-top` slot replaces it. */
  user?: { name: string, description?: string, avatar?: AvatarProps }
  /** Accessible name of the navigation and the section switcher. Default: "Sections". */
  label?: string
}>()

defineSlots<{
  'aside-top'?: () => unknown
  'default'?: () => unknown
}>()

const t = useUiT('patterns')
const shell = inject(AREA_SHELL, undefined)
const sections = computed(() => shell && props.links.every(link => shell.reaches(link)) ? [] : props.links)

const navLabel = computed(() => props.label ?? t('sections', 'Sections'))
</script>

<template>
  <UContainer>
    <div
      class="py-(--area-nav-padding,2rem) lg:py-(--area-nav-padding,2.5rem)"
      :class="!shell && 'lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10'"
    >
      <aside
        v-if="!shell"
        class="hidden lg:block"
      >
        <div class="sticky top-[calc(var(--ui-header-height,4rem)+var(--area-nav-padding,2.5rem))] flex flex-col gap-4">
          <slot name="aside-top">
            <UUser
              v-if="user"
              :name="user.name"
              :description="user.description"
              :avatar="user.avatar"
              size="sm"
              class="px-2.5"
              :ui="{ name: 'truncate', description: 'truncate' }"
            />
          </slot>
          <UNavigationMenu
            :items="links"
            orientation="vertical"
            highlight
            :aria-label="navLabel"
          />
        </div>
      </aside>

      <!-- `self-start`: a stretched grid item has a definite height, which `h-full` cards inside a page would fill. -->
      <div class="flex min-w-0 flex-col gap-4 lg:self-start">
        <PageSectionSwitcher
          v-if="sections.length"
          class="mb-2 lg:hidden"
          :items="sections"
          :label="navLabel"
        />
        <PageTabs
          v-if="shell && sections.length"
          class="hidden lg:flex"
          :items="sections"
          :aria-label="navLabel"
        />
        <slot />
      </div>
    </div>
  </UContainer>
</template>
