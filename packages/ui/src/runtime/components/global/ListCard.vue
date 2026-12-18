<script setup lang="ts">
import { iconTintClass, surfaceClass, type TintColor } from '../../utils/surface'
import { computed, useUiT } from '#imports'

/**
 * A short list in a card (dashboard and overview widgets): title, optional description and `#actions`, rows in the
 * default slot (put `<li>`s inside, they get dividers) and a "View all" link to `to`. `empty` replaces the rows
 * when `isEmpty` is set. Without `title` (a frame that shows the title itself, such as a dashboard item) the header
 * holds only the description and `#actions`, and is left out when there are neither. `icon` puts a small tinted icon
 * (`iconColor`, primary by default) before the title.
 */
const props = defineProps<{
  title?: string
  icon?: string
  /** The icon's tint. Default `primary`. */
  iconColor?: TintColor
  description?: string
  loading?: boolean
  isEmpty?: boolean
  empty?: string
  to?: string
  toLabel?: string
}>()

const t = useUiT('patterns')
const linkLabel = computed(() => props.toLabel ?? t('viewAll', 'View all'))
</script>

<template>
  <section :class="[surfaceClass, 'flex h-full flex-col']">
    <div
      v-if="title || description || $slots.actions"
      class="border-default flex items-center justify-between gap-3 border-b px-4 py-3"
    >
      <div class="flex min-w-0 items-center gap-2.5">
        <span
          v-if="icon && title"
          :class="[iconTintClass(iconColor), 'flex size-7 shrink-0 items-center justify-center rounded-md ring ring-inset']"
        >
          <UIcon
            :name="icon"
            class="size-4"
          />
        </span>
        <div class="min-w-0">
          <h2
            v-if="title"
            class="text-highlighted text-sm font-semibold"
          >
            {{ title }}
          </h2>
          <p
            v-if="description"
            class="text-muted text-xs"
          >
            {{ description }}
          </p>
        </div>
      </div>
      <div
        v-if="$slots.actions"
        class="flex items-center gap-2"
      >
        <slot name="actions" />
      </div>
    </div>
    <!-- In a card taller than its rows (a dashboard row it shares), the empty state sits in the middle of the room. -->
    <div class="flex flex-1 flex-col px-4">
      <div
        v-if="loading"
        class="space-y-3 py-4"
      >
        <USkeleton class="h-4 w-2/3" />
        <USkeleton class="h-4 w-1/2" />
        <USkeleton class="h-4 w-3/5" />
      </div>
      <p
        v-else-if="isEmpty"
        class="text-muted my-auto py-6 text-center text-sm"
      >
        {{ empty }}
      </p>
      <!-- Rows keep their own height; in a card taller than its rows the room is left below them, above the footer. -->
      <ul
        v-else
        class="divide-default divide-y text-sm [&>li]:py-2.5"
      >
        <slot />
      </ul>
    </div>
    <!-- The footer sits at the card's bottom edge, on a line of its own. -->
    <div
      v-if="to"
      class="border-default border-t px-4 py-2.5"
    >
      <UButton
        :to="to"
        variant="link"
        color="neutral"
        size="xs"
        class="p-0"
        trailing-icon="i-lucide-arrow-right"
        :label="linkLabel"
      />
    </div>
  </section>
</template>
