<script setup lang="ts">
import { computed } from 'vue'
import { iconTintClass, surfaceClass, type TintColor } from '../../utils/surface'
import { resolveComponent } from '#imports'

/**
 * A number with a label (and an optional tinted icon and hint). Links to the list it summarises when `to` is set.
 * The default slot replaces `value`; `empty` shows when there is neither. Without `label` the card shows no heading, for
 * a frame that shows the title itself (a dashboard item).
 *
 * `iconColor` tints the icon (primary by default). `delta` is a change next to the value ("+12", "3%"), with an arrow
 * and a colour from `trend`: `up` is green and `down` red, or the other way round with `trendGood: 'down'` (fewer open
 * tickets is good); `neutral` is muted. Say what the change is measured against in `hint`.
 *
 * The hint shows at most two lines (the whole text in its tooltip), so stats side by side keep one height. In a
 * container narrower than 16rem (a stat two to a row on a phone, in a dashboard item) the icon and arrow make way for
 * the number.
 */
const props = withDefaults(defineProps<{
  label?: string
  value?: string | number
  hint?: string
  icon?: string
  /** The icon's tint. Default `primary`. */
  iconColor?: TintColor
  to?: string
  loading?: boolean
  empty?: string
  /** A change shown next to the value, such as `+12` or `3%`. */
  delta?: string | number
  /** The direction of the change: an arrow and a colour for `delta`. Default `neutral`. */
  trend?: 'up' | 'down' | 'neutral'
  /** Which direction is good news (green). Default `up`. */
  trendGood?: 'up' | 'down'
}>(), { iconColor: 'primary', trend: 'neutral', trendGood: 'up' })

const NuxtLink = resolveComponent('NuxtLink')

const hasDelta = computed(() => props.delta !== undefined && props.delta !== null && props.delta !== '')
const trendIcon = computed(() => ({ up: 'i-lucide-trending-up', down: 'i-lucide-trending-down', neutral: 'i-lucide-minus' })[props.trend])
const trendClass = computed(() => {
  if (props.trend === 'neutral') return 'text-muted bg-elevated'
  return props.trend === props.trendGood ? 'text-success bg-success/10' : 'text-error bg-error/10'
})
</script>

<template>
  <component
    :is="to ? NuxtLink : 'section'"
    :to="to"
    :class="[surfaceClass, 'group flex h-full items-center gap-3 p-4', to && 'hover:bg-elevated hover:ring-accented transition-colors focus-visible:outline-2 focus-visible:outline-primary']"
  >
    <span
      v-if="icon"
      :class="[iconTintClass(iconColor), 'flex shrink-0 items-center justify-center rounded-full p-2.5 ring ring-inset @max-3xs:hidden']"
    >
      <UIcon
        :name="icon"
        class="size-5"
      />
    </span>
    <div class="flex min-w-0 flex-1 flex-col gap-1.5">
      <h2
        v-if="label"
        class="text-muted text-xs font-normal uppercase"
      >
        {{ label }}
      </h2>
      <div
        v-if="loading"
        class="space-y-2"
      >
        <USkeleton class="h-5 w-2/3" />
        <USkeleton class="h-4 w-1/3" />
      </div>
      <template v-else-if="$slots.default || (value !== undefined && value !== null && value !== '')">
        <div class="text-highlighted flex flex-wrap items-center gap-2 text-lg font-semibold tabular-nums">
          <slot>
            {{ value }}
          </slot>
          <span
            v-if="hasDelta"
            :class="[trendClass, 'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium']"
            data-stat-delta
          >
            <UIcon
              :name="trendIcon"
              class="size-3.5"
            />
            {{ delta }}
          </span>
        </div>
        <p
          v-if="hint"
          class="text-muted line-clamp-2 text-sm"
          :title="hint"
        >
          {{ hint }}
        </p>
      </template>
      <p
        v-else
        class="text-muted text-sm"
      >
        {{ empty }}
      </p>
    </div>
    <UIcon
      v-if="to"
      name="i-lucide-arrow-right"
      class="text-dimmed group-hover:text-default size-4 shrink-0 transition-colors @max-3xs:hidden"
    />
  </component>
</template>
