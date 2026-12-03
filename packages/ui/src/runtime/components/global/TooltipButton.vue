<script setup lang="ts">
import type { ButtonProps, ButtonSlots, KbdProps, TooltipProps } from '@nuxt/ui'
import type { ShortcutLevel } from '../../composables/useShortcut'
import { computed, getCurrentInstance, useAttrs, useRuntimeConfig, useShortcut, useSlots, useTemplateRef } from '#imports'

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
 *
 * `kbds` (`['meta', 'enter']` for ⌘↵, Ctrl+↵ off macOS) binds a keyboard shortcut to the button's own action: the
 * form named by its `form` attribute is submitted, otherwise its click listener runs, otherwise the button is clicked.
 * It never fires while the button is disabled or loading. While this button is the one that would fire (see
 * `useShortcut`: `shortcutLevel` and recency decide between buttons bound to the same keys) the keys show in the
 * button (from `sm` up), in its tooltip and in `aria-keyshortcuts`.
 */
defineOptions({ inheritAttrs: false })

interface Props extends /* @vue-ignore */ ButtonProps {
  /** The tooltip text, or the full `UTooltip` props (`text`, `kbds`, `content`, `delayDuration`, …). */
  tooltip?: string | TooltipProps
  /** A keyboard shortcut for the button's action, in Nuxt UI's `kbds` shape: `['meta', 'enter']`. */
  kbds?: KbdProps['value'][]
  /** Which registrant of the same keys wins: `overlay` > `form` (default) > `page`, then the most recent. */
  shortcutLevel?: ShortcutLevel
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

const inactive = computed(() => isOn(attrs.disabled) || isOn(attrs.loading))

const buttonRef = useTemplateRef<{ $el?: unknown }>('button')

/** The button's own action, run by its shortcut. */
function runAction(event: KeyboardEvent) {
  const form = attrs.form
  if (typeof form === 'string' && form) {
    const target = document.getElementById(form)
    if (target instanceof HTMLFormElement) {
      target.requestSubmit()
      return
    }
  }
  const listeners = ([] as unknown[]).concat(attrs.onClick).filter(fn => typeof fn === 'function') as ((e: Event) => unknown)[]
  if (listeners.length) {
    for (const listener of listeners) listener(event)
    return
  }
  // A submit button inside its form, or a link.
  const el = buttonRef.value?.$el
  if (el instanceof HTMLElement) el.click()
}

// Bound only on buttons that pass `kbds` at all (even `undefined`), so plain buttons add no key listener.
const bindsShortcut = Object.prototype.hasOwnProperty.call(getCurrentInstance()?.vnode.props ?? {}, 'kbds')
const shortcut = bindsShortcut
  ? useShortcut(() => props.kbds, runAction, {
      level: () => props.shortcutLevel,
      enabled: () => !inactive.value,
    })
  : undefined
const shortcutActive = computed(() => Boolean(shortcut?.active.value && props.kbds?.length))
// The key hint on the button and in its tooltip; `frigearUi.shortcuts.hints: false` hides it, the keys still work.
const hintsOn = useRuntimeConfig().public.frigearUi?.shortcuts?.hints !== false
const showHint = computed(() => hintsOn && shortcutActive.value)

const tooltipProps = computed<TooltipProps>(() =>
  typeof props.tooltip === 'string' ? { text: props.tooltip } : { ...props.tooltip },
)

const tooltipText = computed(() => tooltipProps.value.text?.trim() || undefined)

const hasTooltip = computed(() => Boolean(tooltipText.value || slots.tooltip || tooltipProps.value.kbds?.length))

/** The tooltip props, with the shortcut keys added when the tooltip shows and has none of its own. */
const tooltipBindings = computed<TooltipProps>(() =>
  showHint.value && hasTooltip.value && !tooltipProps.value.kbds?.length
    ? { ...tooltipProps.value, kbds: props.kbds }
    : tooltipProps.value,
)

const buttonAttrs = computed(() => {
  const label = attrs.label
  const ariaLabel = attr('aria-label', 'ariaLabel')
  const iconOnly = !label && !slots.default
  const named = !iconOnly || ariaLabel || !tooltipText.value ? attrs : { ...attrs, 'aria-label': tooltipText.value }
  const keyshortcuts = shortcutActive.value ? shortcut?.keyshortcuts.value : undefined
  return keyshortcuts ? { ...named, 'aria-keyshortcuts': keyshortcuts } : named
})

/** Whether the `trailing` slot is filled: the caller's own, the key hint, or both. */
const hasTrailing = computed(() => Boolean(slots.trailing) || showHint.value)
const block = computed(() => isOn(attrs.block))

/** The slots handed on to `UButton` as they are (every slot but `tooltip` and `trailing`). */
const buttonSlots = computed(() =>
  Object.keys(slots).filter(name => name !== 'tooltip' && name !== 'trailing') as (keyof ButtonSlots)[],
)
</script>

<template>
  <UButton
    v-if="!hasProvider"
    ref="button"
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
    <template
      v-if="hasTrailing"
      #trailing="slotProps"
    >
      <slot
        name="trailing"
        v-bind="slotProps"
      >
        <UIcon
          v-if="typeof attrs.trailingIcon === 'string' || typeof attrs['trailing-icon'] === 'string'"
          :name="String(attrs.trailingIcon ?? attrs['trailing-icon'])"
          data-slot="trailingIcon"
          :class="slotProps.ui.trailingIcon()"
        />
      </slot>
      <span
        v-if="showHint"
        class="hidden sm:inline-flex items-center gap-1"
        aria-hidden="true"
        data-slot="shortcut"
      >
        <UKbd
          v-for="key in kbds"
          :key="String(key)"
          :value="key"
          size="md"
          class="bg-black/70 font-medium text-white ring-0"
        />
      </span>
    </template>
  </UButton>
  <UTooltip
    v-else
    v-bind="tooltipBindings"
    :disabled="!hasTooltip || tooltipProps.disabled"
  >
    <span
      v-if="hasTooltip && inactive"
      tabindex="0"
      data-slot="tooltip-trigger"
      :class="[block ? 'flex w-full' : 'inline-flex', 'cursor-not-allowed']"
    >
      <UButton
        ref="button"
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
        <template
          v-if="hasTrailing"
          #trailing="slotProps"
        >
          <slot
            name="trailing"
            v-bind="slotProps"
          >
            <UIcon
              v-if="typeof attrs.trailingIcon === 'string' || typeof attrs['trailing-icon'] === 'string'"
              :name="String(attrs.trailingIcon ?? attrs['trailing-icon'])"
              data-slot="trailingIcon"
              :class="slotProps.ui.trailingIcon()"
            />
          </slot>
          <span
            v-if="showHint"
            class="hidden sm:inline-flex items-center gap-1"
            aria-hidden="true"
            data-slot="shortcut"
          >
            <UKbd
              v-for="key in kbds"
              :key="String(key)"
              :value="key"
              size="md"
              class="bg-black/70 font-medium text-white ring-0"
            />
          </span>
        </template>
      </UButton>
    </span>
    <UButton
      v-else
      ref="button"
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
      <template
        v-if="hasTrailing"
        #trailing="slotProps"
      >
        <slot
          name="trailing"
          v-bind="slotProps"
        >
          <UIcon
            v-if="typeof attrs.trailingIcon === 'string' || typeof attrs['trailing-icon'] === 'string'"
            :name="String(attrs.trailingIcon ?? attrs['trailing-icon'])"
            data-slot="trailingIcon"
            :class="slotProps.ui.trailingIcon()"
          />
        </slot>
        <span
          v-if="showHint"
          class="hidden sm:inline-flex items-center gap-1"
          aria-hidden="true"
          data-slot="shortcut"
        >
          <UKbd
            v-for="key in kbds"
            :key="String(key)"
            :value="key"
            size="md"
            class="bg-black/70 font-medium text-white ring-0"
          />
        </span>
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
