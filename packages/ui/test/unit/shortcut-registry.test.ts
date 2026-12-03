import { describe, expect, it, vi } from 'vitest'
import {
  createShortcutRegistry,
  shortcutAriaKeys,
  shortcutCombo,
  shortcutHasModifier,
} from '../../src/runtime/utils/shortcutRegistry'

describe('shortcut registry', () => {
  it('lets the highest level win, whatever the order', () => {
    const registry = createShortcutRegistry()
    const overlay = registry.add('meta_enter', 'overlay')
    const form = registry.add('meta_enter', 'form')
    const page = registry.add('meta_enter', 'page')
    expect(registry.top('meta_enter')).toBe(overlay)
    registry.remove(overlay)
    expect(registry.top('meta_enter')).toBe(form)
    registry.remove(form)
    expect(registry.isTop(page)).toBe(true)
  })

  it('lets the most recent entry win within a level', () => {
    const registry = createShortcutRegistry()
    const slideover = registry.add('meta_enter', 'overlay')
    const confirm = registry.add('meta_enter', 'overlay')
    expect(registry.top('meta_enter')).toBe(confirm)
    registry.remove(confirm)
    expect(registry.top('meta_enter')).toBe(slideover)
  })

  it('makes a re-enabled entry the most recent one', () => {
    const registry = createShortcutRegistry()
    const first = registry.add('meta_enter', 'form')
    const second = registry.add('meta_enter', 'form')
    registry.setEnabled(first, false)
    expect(registry.top('meta_enter')).toBe(second)
    registry.setEnabled(first, true)
    expect(registry.top('meta_enter')).toBe(first)
    expect(registry.isTop(second)).toBe(false)
  })

  it('skips disabled entries, even of a higher level', () => {
    const registry = createShortcutRegistry()
    const page = registry.add('meta_enter', 'page')
    const overlay = registry.add('meta_enter', 'overlay', false)
    expect(registry.top('meta_enter')).toBe(page)
    expect(registry.isTop(overlay)).toBe(false)
    registry.setEnabled(page, false)
    expect(registry.top('meta_enter')).toBeUndefined()
  })

  it('keeps combos independent', () => {
    const registry = createShortcutRegistry()
    const submit = registry.add('meta_enter', 'page')
    const search = registry.add('meta_k', 'form')
    registry.add('meta_enter_shift', 'overlay')
    expect(registry.isTop(submit)).toBe(true)
    expect(registry.isTop(search)).toBe(true)
  })

  it('reports changes, and only real ones', () => {
    const onChange = vi.fn()
    const registry = createShortcutRegistry(onChange)
    const entry = registry.add('meta_enter', 'form')
    registry.setEnabled(entry, true)
    registry.setEnabled(entry, false)
    registry.remove(entry)
    registry.remove(entry)
    expect(onChange).toHaveBeenCalledTimes(3)
    expect(registry.isTop(entry)).toBe(false)
  })
})

describe('shortcut keys', () => {
  it('writes the defineShortcuts key', () => {
    expect(shortcutCombo(['meta', 'Enter'])).toBe('meta_enter')
    expect(shortcutCombo(['meta', undefined, 'shift', 'p'])).toBe('meta_shift_p')
    expect(shortcutCombo(undefined)).toBe('')
  })

  it('fires in fields only with a modifier other than shift', () => {
    expect(shortcutHasModifier('meta_enter')).toBe(true)
    expect(shortcutHasModifier('alt_n')).toBe(true)
    expect(shortcutHasModifier('shift_n')).toBe(false)
    expect(shortcutHasModifier('g-d')).toBe(false)
  })

  it('writes aria-keyshortcuts per platform, both spellings when unknown', () => {
    expect(shortcutAriaKeys('meta_enter', true)).toBe('Meta+Enter')
    expect(shortcutAriaKeys('meta_enter', false)).toBe('Control+Enter')
    expect(shortcutAriaKeys('meta_enter', undefined)).toBe('Meta+Enter Control+Enter')
    expect(shortcutAriaKeys('ctrl_shift_p', undefined)).toBe('Control+Shift+P')
    expect(shortcutAriaKeys('alt_arrowdown', true)).toBe('Alt+ArrowDown')
    expect(shortcutAriaKeys('', true)).toBe('')
  })
})
