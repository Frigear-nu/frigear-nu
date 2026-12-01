<script setup lang="ts">
import type { ButtonProps, ButtonSlots, TooltipProps } from '@nuxt/ui'
import { computed, getCurrentInstance, useAttrs, useSlots } from '#imports'

/**
 * A `UButton` with a tooltip that says what the action does. Takes every `UButton` prop, slot and listener, plus
 * `tooltip` (text, or `UTooltip` props) or a `#tooltip` slot. Without either it is a plain `UButton`.
 *
 * An icon-only button gets the tooltip text as its accessible name. A disabled or loading button is wrapped in a
 * focusable span, so the tooltip can still explain the action: disabled buttons get no pointer or focus events, so
 * the button itself is `pointer-events-none` and the span is the trigger.
 *
 * `UTooltip` needs the tooltip provider of `UApp`. Outside one (a bare test fixture, say) it renders the plain button,
 * still named after the tooltip, instead of failing the render.
 */
defineOptions({ inheritAttrs: false })

interface Props extends /* @vue-ignore */ ButtonProps {
  /** The tooltip text, or the full `UTooltip` props (`text`, `kbds`, `content`, `delayDuration`, …). */
  tooltip?: string | TooltipProps
}

const props = defineProps<Props>()

defineSlots<ButtonSlots & {
  /** The tooltip content; wins over the `tooltip` prop. */
  tooltip?: () => unknown
}>()

/**
 * Whether a reka-ui `TooltipProvider` (from `UApp`) is in scope. Its context symbol lives inside reka-ui, which this
 * package does not depend on, so look it up by description along the injection chain of the component.
 */
function tooltipProviderInScope(): boolean {
  let provides = (getCurrentInstance() as unknown as { provides?: object } | null)?.provides
  while (provides) {
    if (Object.getOwnPropertySymbols(provides).some(key => key.description === 'TooltipProviderContext')) return true
    provides = Object.getPrototypeOf(provides) as object | undefined
  }
  return false
}

const hasProvider = tooltipProviderInScope()

const attrs = useAttrs()
const slots = useSlots()

function attr(name: string, camel: string): unknown {
  return attrs[name] ?? attrs[camel]
}

function isOn(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false
}

const tooltipProps = computed<TooltipProps>(() =>
  typeof props.tooltip === 'string' ? { text: props.tooltip } : { ...props.tooltip },
)

const tooltipText = computed(() => tooltipProps.value.text?.trim() || undefined)

const hasTooltip = computed(() => Boolean(tooltipText.value || slots.tooltip || tooltipProps.value.kbds?.length))

const buttonAttrs = computed(() => {
  const label = attrs.label
  const ariaLabel = attr('aria-label', 'ariaLabel')
  const iconOnly = !label && !slots.default
  if (!iconOnly || ariaLabel || !tooltipText.value) return attrs
  return { ...attrs, 'aria-label': tooltipText.value }
})

const inactive = computed(() => isOn(attrs.disabled) || isOn(attrs.loading))
const block = computed(() => isOn(attrs.block))

/** The slots handed on to `UButton` (every slot but `tooltip`). */
const buttonSlots = computed(() => Object.keys(slots).filter(name => name !== 'tooltip') as (keyof ButtonSlots)[])
</script>

<template>
  <UButton
    v-if="!hasProvider"
    v-bind="buttonAttrs"
  >
    <template
      v-for="name in buttonSlots"
      #[name]="slotProps"
    >
      <slot
        :name="name"
        v-bind="slotProps"
      />
    </template>
  </UButton>
  <UTooltip
    v-else
    v-bind="tooltipProps"
    :disabled="!hasTooltip || tooltipProps.disabled"
  >
    <span
      v-if="hasTooltip && inactive"
      tabindex="0"
      data-slot="tooltip-trigger"
      :class="[block ? 'flex w-full' : 'inline-flex', 'cursor-not-allowed']"
    >
      <UButton
        v-bind="buttonAttrs"
        class="pointer-events-none"
      >
        <template
          v-for="name in buttonSlots"
          #[name]="slotProps"
        >
          <slot
            :name="name"
            v-bind="slotProps"
          />
        </template>
      </UButton>
    </span>
    <UButton
      v-else
      v-bind="buttonAttrs"
    >
      <template
        v-for="name in buttonSlots"
        #[name]="slotProps"
      >
        <slot
          :name="name"
          v-bind="slotProps"
        />
      </template>
    </UButton>
    <template
      v-if="$slots.tooltip"
      #content
    >
      <slot name="tooltip" />
    </template>
  </UTooltip>
</template>
