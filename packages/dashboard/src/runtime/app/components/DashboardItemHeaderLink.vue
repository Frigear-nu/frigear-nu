<script setup lang="ts">
import { useModuleT } from '#imports'
import type { DashboardItemLink } from '../../../types'

// The link at the end of a dashboard item's header ("All tickets"). Its own component, placed after the item's body,
// and given a function rather than the link: it reads the link when it renders itself, which is after the item's
// component has started (and bound its link) on the server and in the browser alike, so both render the same HTML.
const props = defineProps<{
  link: () => DashboardItemLink | null
  /** Whether it shows; `false` hides it (outside a `<Dashboard>`, whose stylesheet hides it otherwise). */
  shown?: () => boolean
}>()

const t = useModuleT('dashboard')
</script>

<template>
  <ULink
    v-if="props.link()"
    v-show="props.shown?.() ?? true"
    :to="props.link()!.to"
    class="text-muted hover:text-primary absolute end-4 top-0 flex h-11 items-center gap-1 text-xs font-medium transition-colors"
    data-dashboard-item-link
  >
    {{ props.link()!.label || t('item.viewAll', 'View all') }}
    <UIcon
      name="i-lucide-arrow-right"
      class="size-3.5"
    />
  </ULink>
</template>
