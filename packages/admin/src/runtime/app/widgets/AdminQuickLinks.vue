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
    <div
      v-else
      class="flex flex-col gap-4"
    >
      <!-- Each group starts on a row of its own: a full-width heading, then its links. A card of a column or two (beside
           another item) lists them as compact rows; a wide one (the only item, or a full row) as tiles with the menu
           item's description, in two or three columns. A container query: the card's width, not the screen's. -->
      <nav
        v-for="group in groups"
        :key="group.id"
        :aria-label="group.label"
        class="min-w-0"
      >
        <h3 class="text-muted pb-2 text-xs font-normal uppercase">
          {{ group.label }}
        </h3>
        <!-- The rows reach 0.5rem past the text on each side for their hover background, so icons and text line up with
             the card's padding, as in a ListCard. -->
        <ul class="-mx-2 grid grid-cols-1 gap-x-6 gap-y-0.5 @3xl:mx-0 @3xl:grid-cols-2 @3xl:gap-3 @5xl:grid-cols-3">
          <li
            v-for="item in group.items"
            :key="item.id ?? item.to"
            class="min-w-0"
          >
            <ULink
              :to="linkOf(item)"
              :target="item.external ? '_blank' : undefined"
              class="group hover:bg-elevated focus-visible:outline-primary @3xl:ring-default @3xl:hover:ring-accented flex h-full items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors focus-visible:outline-2 @3xl:gap-3 @3xl:p-3 @3xl:ring"
            >
              <span class="bg-primary/10 text-primary @3xl:ring-primary/25 flex size-7 shrink-0 items-center justify-center rounded-md @3xl:size-9 @3xl:rounded-full @3xl:ring @3xl:ring-inset">
                <UIcon
                  :name="item.icon ?? 'i-lucide-circle'"
                  class="size-4"
                />
              </span>
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="text-default group-hover:text-highlighted @3xl:text-highlighted truncate @3xl:font-medium">{{ item.label }}</span>
                <span
                  v-if="item.description"
                  class="text-muted hidden text-xs @3xl:line-clamp-2"
                >{{ item.description }}</span>
              </span>
              <UIcon
                name="i-lucide-chevron-right"
                class="text-dimmed group-hover:text-muted size-4 shrink-0 transition-colors"
              />
            </ULink>
          </li>
        </ul>
      </nav>
    </div>
  </section>
</template>
