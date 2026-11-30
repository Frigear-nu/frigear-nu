import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FormDefinition } from '../../src/types'
import { applyFormDraft, formDraftAnswers, formDraftKey, parseFormDraft } from '../../src/runtime/utils/draft'
import { formDefinitionSchema } from '../../src/runtime/utils/definition'

// The composable needs only `ref` and the scope hooks; outside a component there is no scope.
vi.mock('#imports', () => ({
  ref: <T>(value: T) => ({ value }),
  getCurrentScope: () => undefined,
  onScopeDispose: () => {},
}))

const { useFormDraft } = await import('../../src/runtime/app/composables/useFormDraft')

/** A Map-backed localStorage, installed on a stub `window`. */
function installStorage() {
  const items = new Map<string, string>()
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
  vi.stubGlobal('window', { localStorage: storage, addEventListener: () => {}, removeEventListener: () => {} })
  return items
}

const definition = {
  steps: [{
    id: 'main',
    fields: [
      { key: 'intro', type: 'markdown', content: 'Hi' },
      { key: 'name', type: 'text' },
      { key: 'agree', type: 'checkbox' },
      { key: 'cv', type: 'file' },
      { key: 'human', type: 'captcha' },
      { key: 'notes', type: 'textarea' },
      { key: 'account', type: 'text', draft: false },
    ],
  }],
} satisfies Pick<FormDefinition, 'steps'>

describe('draft helpers', () => {
  it('keys a draft by slug and version', () => {
    expect(formDraftKey('board', 3)).toBe('forms:draft:board:3')
  })

  it('keeps typed answers and leaves out files, captcha tokens and empty answers', () => {
    const file = new File(['x'], 'cv.pdf')
    const answers = formDraftAnswers(definition, { name: 'Ada', agree: true, cv: [file], human: 'token', notes: '', stray: 'x' })
    expect(answers).toEqual({ name: 'Ada', agree: true })
  })

  it('neither saves nor restores a field that opts out', () => {
    expect(formDraftAnswers(definition, { name: 'Ada', account: '1234 5678' })).toEqual({ name: 'Ada' })
    const state: Record<string, unknown> = { name: undefined, account: undefined }
    expect(applyFormDraft(definition, state, { name: 'Ada', account: '1234 5678' })).toBe(1)
    expect(state.account).toBeUndefined()
    expect(formDefinitionSchema.safeParse({ mode: 'single', steps: definition.steps }).success).toBe(true)
  })

  it('treats malformed storage as no draft', () => {
    expect(parseFormDraft(null)).toBeUndefined()
    expect(parseFormDraft('{')).toBeUndefined()
    expect(parseFormDraft('{"answers":[1]}')).toBeUndefined()
    expect(parseFormDraft('{"savedAt":"t","answers":{"name":"Ada"}}')).toEqual({ savedAt: 't', answers: { name: 'Ada' } })
  })

  it('restores only fields the definition still has', () => {
    const state: Record<string, unknown> = { name: undefined, agree: false }
    expect(applyFormDraft(definition, state, { name: 'Ada', removed: 'x', cv: ['x'], human: 't' })).toBe(1)
    expect(state).toEqual({ name: 'Ada', agree: false })
  })
})

describe('useFormDraft', () => {
  let items: Map<string, string>

  beforeEach(() => {
    vi.useFakeTimers()
    items = installStorage()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('saves debounced under forms:draft:<slug>:<version> and restores', () => {
    const draft = useFormDraft('board', 2)
    const state: Record<string, unknown> = { name: 'A' }
    draft.save(definition, state)
    state.name = 'Ada'
    draft.save(definition, state)
    expect(items.size).toBe(0)
    vi.advanceTimersByTime(500)
    expect(JSON.parse(items.get('forms:draft:board:2')!).answers).toEqual({ name: 'Ada' })

    const next: Record<string, unknown> = { name: undefined }
    const again = useFormDraft('board', 2)
    expect(again.restore(definition, next)).toBe(true)
    expect(again.restored.value).toBe(true)
    expect(next.name).toBe('Ada')
    expect(useFormDraft('board', 3).restore(definition, {})).toBe(false)
  })

  it('never stores files', () => {
    const draft = useFormDraft('board', 1)
    draft.write(definition, { name: 'Ada', cv: [new File(['x'], 'cv.pdf')], account: '1234' })
    expect(JSON.parse(items.get('forms:draft:board:1')!).answers).toEqual({ name: 'Ada' })
  })

  it('removes the draft when the answers are emptied', () => {
    const draft = useFormDraft('board', 1)
    draft.write(definition, { name: 'Ada' })
    draft.write(definition, { name: '' })
    expect(items.has('forms:draft:board:1')).toBe(false)
  })

  it('clear drops the draft and a pending write', () => {
    const draft = useFormDraft('board', 1)
    draft.write(definition, { name: 'Ada' })
    draft.restore(definition, {})
    draft.save(definition, { name: 'Later' })
    draft.clear()
    vi.advanceTimersByTime(1000)
    expect(items.has('forms:draft:board:1')).toBe(false)
    expect(draft.restored.value).toBe(false)
  })

  it('works without storage', () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('blocked')
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    })
    const draft = useFormDraft('board', 1)
    expect(() => draft.write(definition, { name: 'Ada' })).not.toThrow()
    expect(draft.restore(definition, {})).toBe(false)
    expect(() => draft.clear()).not.toThrow()
  })
})
