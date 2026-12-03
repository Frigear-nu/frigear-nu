import type { MaybeRefOrGetter } from 'vue'
import type { ShortcutLevel } from '../types'
import type { ShortcutEntry, ShortcutKeys } from '../utils/shortcutRegistry'
import { createShortcutRegistry, shortcutAriaKeys, shortcutCombo, shortcutHasModifier } from '../utils/shortcutRegistry'
import {
  computed,
  defineShortcuts,
  onMounted,
  onScopeDispose,
  shallowRef,
  toValue,
  useKbd,
  useNuxtApp,
  useRuntimeConfig,
  watch,
} from '#imports'

export type { ShortcutLevel }

export interface ShortcutOptions {
  /** `overlay` (slideovers, modals) beats `form` (the default) beats `page` (a page's primary action). */
  level?: MaybeRefOrGetter<ShortcutLevel | undefined>
  /** Off: the entry gives way to the next one and the keys do nothing here. Default on. */
  enabled?: MaybeRefOrGetter<boolean | undefined>
}

// One registry per browser tab. Nothing registers on the server, so no state is shared between requests.
const version = shallowRef(0)
const registry = createShortcutRegistry(() => {
  version.value++
})

/**
 * Binds a key combo (Nuxt UI's `kbds` shape: `['meta', 'enter']`, `['meta', 'shift', 'p']`) to `handler`, through
 * `defineShortcuts`. `meta` is ⌘ on macOS and Ctrl elsewhere. Combos with a modifier (meta, ctrl, alt) also fire
 * while the user types in a field; bare keys do not.
 *
 * Unlike a bare `defineShortcuts`, only the topmost registrant of a combo runs it: the highest `level`, then the one
 * registered or enabled most recently. So ⌘↵ in a slideover submits the slideover, not the page form behind it, and a
 * confirm opened over the slideover wins over both. Different combos never shadow each other.
 *
 * `active` says whether this registrant is the one that would fire (show the key hint only then); `keyshortcuts` is
 * the matching `aria-keyshortcuts` value. During the server render and hydration every enabled registrant counts as
 * active and `keyshortcuts` lists both the macOS and the other spelling of `meta`, so the markup matches; the real
 * values follow on mount.
 *
 * Avoid combos the browser keeps for itself (⌘S, ⌘W, ⌘T, ⌘N, ⌘L).
 */
export function useShortcut(
  kbds: MaybeRefOrGetter<ShortcutKeys | null | undefined>,
  handler: (event: KeyboardEvent) => void,
  options: ShortcutOptions = {},
) {
  // `frigearUi.shortcuts.enabled: false` turns every shortcut off: nothing binds, no hint shows.
  const on = useRuntimeConfig().public.frigearUi?.shortcuts?.enabled !== false
  const combo = computed(() => on ? shortcutCombo(toValue(kbds)) : undefined)
  const level = computed<ShortcutLevel>(() => toValue(options.level) ?? 'form')
  const enabled = computed(() => toValue(options.enabled) ?? true)

  const nuxtApp = useNuxtApp()
  // Until mounted after hydration, render as the server did: every enabled registrant active, platform unknown.
  const settled = shallowRef(import.meta.client && !nuxtApp.isHydrating)
  if (import.meta.client && !settled.value) {
    onMounted(() => {
      settled.value = true
    })
  }

  let entry: ShortcutEntry | undefined
  if (import.meta.client) {
    watch([combo, level], ([key, lvl]) => {
      if (entry) registry.remove(entry)
      entry = key ? registry.add(key, lvl, enabled.value) : undefined
    }, { immediate: true })
    watch(enabled, (on) => {
      if (entry) registry.setEnabled(entry, on)
    })
    onScopeDispose(() => {
      if (entry) registry.remove(entry)
      entry = undefined
    })
  }

  const active = computed(() => {
    if (!combo.value || !enabled.value) return false
    if (!settled.value) return true
    void version.value
    return Boolean(entry && registry.isTop(entry))
  })

  const { macOS } = useKbd()
  const keyshortcuts = computed(() =>
    active.value ? shortcutAriaKeys(combo.value, settled.value ? Boolean(macOS.value) : undefined) : undefined,
  )

  // Only the topmost registrant binds the combo, so the others neither fire nor swallow the key.
  defineShortcuts(computed(() => {
    if (!settled.value || !active.value) return {}
    return {
      [combo.value]: {
        usingInput: shortcutHasModifier(combo.value),
        handler: (event?: KeyboardEvent) => {
          if (!event || event.isComposing || event.repeat || !active.value) return
          handler(event)
        },
      },
    }
  }))

  return { active, keyshortcuts }
}
