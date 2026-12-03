// The pure side of `useShortcut()`: which registrant of a key combo gets to run it, and how a combo is written for
// `defineShortcuts` and `aria-keyshortcuts`.
import type { ShortcutLevel } from '../types'

const LEVEL_RANK: Record<ShortcutLevel, number> = { page: 0, form: 1, overlay: 2 }

export interface ShortcutEntry {
  /** The normalized combo (`meta_enter`). */
  readonly combo: string
  readonly level: ShortcutLevel
  enabled: boolean
  /** When the entry was last registered or enabled; the most recent wins within a level. */
  order: number
}

export interface ShortcutRegistry {
  /** Registers a combo; a new entry is the most recent one. */
  add: (combo: string, level: ShortcutLevel, enabled?: boolean) => ShortcutEntry
  /** Turns an entry on or off; turning it on makes it the most recent one. */
  setEnabled: (entry: ShortcutEntry, enabled: boolean) => void
  remove: (entry: ShortcutEntry) => void
  /** The entry that runs `combo`: the enabled one of the highest level, then the most recent. */
  top: (combo: string) => ShortcutEntry | undefined
  isTop: (entry: ShortcutEntry) => boolean
}

/** A registry of shortcut entries. `onChange` runs after every change (the composable bumps a reactive version). */
export function createShortcutRegistry(onChange?: () => void): ShortcutRegistry {
  const entries = new Set<ShortcutEntry>()
  let seq = 0

  function top(combo: string): ShortcutEntry | undefined {
    let best: ShortcutEntry | undefined
    for (const entry of entries) {
      if (entry.combo !== combo || !entry.enabled) continue
      if (!best
        || LEVEL_RANK[entry.level] > LEVEL_RANK[best.level]
        || (LEVEL_RANK[entry.level] === LEVEL_RANK[best.level] && entry.order > best.order)) {
        best = entry
      }
    }
    return best
  }

  return {
    add(combo, level, enabled = true) {
      const entry: ShortcutEntry = { combo, level, enabled, order: ++seq }
      entries.add(entry)
      onChange?.()
      return entry
    },
    setEnabled(entry, enabled) {
      if (entry.enabled === enabled) return
      entry.enabled = enabled
      if (enabled) entry.order = ++seq
      onChange?.()
    },
    remove(entry) {
      if (entries.delete(entry)) onChange?.()
    },
    top,
    isTop: entry => entries.has(entry) && top(entry.combo) === entry,
  }
}

/** The keys of a combo as Nuxt UI's `kbds` take them: `['meta', 'enter']`. */
export type ShortcutKeys = readonly (string | undefined)[]

/** The `defineShortcuts` key of a combo (`meta_enter`), lower case; empty when there are no keys. */
export function shortcutCombo(kbds: ShortcutKeys | null | undefined): string {
  return (kbds ?? []).filter((key): key is string => Boolean(key)).join('_').toLowerCase()
}

const MODIFIERS = new Set(['meta', 'command', 'ctrl', 'control', 'alt', 'option'])

/** Whether a combo has a modifier other than shift; only those fire while the user types in a field. */
export function shortcutHasModifier(combo: string): boolean {
  return combo.split('_').some(key => MODIFIERS.has(key))
}

const ARIA_KEYS: Record<string, string> = {
  command: 'Meta',
  ctrl: 'Control',
  control: 'Control',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  enter: 'Enter',
  escape: 'Escape',
  space: 'Space',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  home: 'Home',
  end: 'End',
}

function ariaKey(key: string, macOS: boolean): string {
  if (key === 'meta') return macOS ? 'Meta' : 'Control'
  if (ARIA_KEYS[key]) return ARIA_KEYS[key]
  if (key.length === 1) return key.toUpperCase()
  return key.charAt(0).toUpperCase() + key.slice(1)
}

/**
 * The `aria-keyshortcuts` value of a combo. `meta` is Meta on macOS and Control elsewhere, as `defineShortcuts` binds
 * it; with `macOS` unknown (server render, before hydration) a `meta` combo lists both, space-separated.
 */
export function shortcutAriaKeys(combo: string, macOS: boolean | undefined): string {
  if (!combo) return ''
  const keys = combo.split('_')
  const write = (mac: boolean) => keys.map(key => ariaKey(key, mac)).join('+')
  if (macOS !== undefined || !keys.includes('meta')) return write(Boolean(macOS))
  const mac = write(true)
  const other = write(false)
  return mac === other ? mac : `${mac} ${other}`
}
