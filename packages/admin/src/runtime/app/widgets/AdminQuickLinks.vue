<script setup lang="ts">
import { computed, surfaceClass, useLocaleLink, useMenu, useModuleT } from '#imports'

defineOptions({ name: 'AdminQuickLinks' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// Quick links to every page of the admin sidebar's Manage and Settings groups (the Overview group only holds the
// dashboard), as compact rows with the menu item's icon, grouped like the sidebar.
const t = useModuleT('admin')
const { localize } = useLocaleLink()
const { data: menu, status } = useMenu('admin.nav.*')

const groups = computed(() => {
  const items = (menu.value ?? []).filter(item => item.id !== 'admin-dashboard' && item.to)
  return [
    { id: 'manage', label: t('nav.groups.manage', 'Manage'), items: items.filter(item => (item.group ?? 'nav') === 'nav') },
    { id: 'settings', label: t('nav.groups.settings', 'Settings'), items: items.filter(item => item.group === 'nav.settings') },
  ].filter(group => group.items.length)
})
const linkOf = (item: { to?: string, external?: boolean }) => item.to && !item.external ? localize(item.to) : item.to
</script>

<template>
  <section :class="[surfaceClass, '@container flex h-full flex-col gap-4 p-4']">
    <h2
      v-if="!framed"
      class="text-highlighted text-sm font-semibold"
    >
      {{ t('quickLinks.title', 'Quick links') }}
    </h2>
    <div
      v-if="status === 'pending' && !menu"
      class="grid gap-2 @xl:grid-cols-2"
    >
      <USkeleton
        v-for="index in 4"
        :key="index"
        class="h-9"
      />
    </div>
    <p
      v-else-if="!groups.length"
      class="text-muted py-4 text-center text-sm"
    >
      {{ t('dashboard.empty', 'Nothing here yet. Modules add their admin pages and widgets automatically.') }}
    </p>
    <!-- One flow of links in as many columns as the card's width allows (a container query: the card, not the screen),
         so a long group and a short one still fill the columns evenly. -->
    <div
      v-else
      class="columns-1 gap-x-6 @xl:columns-2 @4xl:columns-3"
    >
      <nav
        v-for="group in groups"
        :key="group.id"
        :aria-label="group.label"
        class="min-w-0"
      >
        <!-- The heading is exactly one link row high (h-10.5 = a row's 40px plus its 2px gap), so the rows of every
             column sit on one grid wherever the columns break. -->
        <h3 class="text-muted flex h-10.5 break-after-avoid items-end px-2 pb-2 text-xs font-normal uppercase">
          {{ group.label }}
        </h3>
        <ul>
          <li
            v-for="item in group.items"
            :key="item.id ?? item.to"
            class="break-inside-avoid pb-0.5"
          >
            <ULink
              :to="linkOf(item)"
              :target="item.external ? '_blank' : undefined"
              class="group hover:bg-elevated focus-visible:outline-primary flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors focus-visible:outline-2"
            >
              <span class="bg-primary/10 text-primary flex size-7 shrink-0 items-center justify-center rounded-md">
                <UIcon
                  :name="item.icon ?? 'i-lucide-circle'"
                  class="size-4"
                />
              </span>
              <span class="text-default group-hover:text-highlighted min-w-0 flex-1 truncate">{{ item.label }}</span>
              <UIcon
                name="i-lucide-chevron-right"
                class="text-dimmed size-4 shrink-0"
              />
            </ULink>
          </li>
        </ul>
      </nav>
    </div>
  </section>
</template>
