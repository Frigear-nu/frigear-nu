import type { FormDefinition } from '../../../types'
import { applyFormDraft, formDraftAnswers, formDraftKey, parseFormDraft } from '../../utils/draft'
import { getCurrentScope, onScopeDispose, ref } from '#imports'

type Definition = Pick<FormDefinition, 'steps'>

/** localStorage, or `undefined` on the server and wherever the browser refuses it (private mode, blocked storage). */
function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  }
  catch {
    return undefined
  }
}

/**
 * Keeps the answers of one version of a form in localStorage (`forms:draft:<slug>:<version>`), so a reload or a
 * closed tab does not lose them. Files, captcha tokens and empty answers are never stored. Writes are debounced and
 * every storage access is guarded: a browser without storage just has no drafts.
 *
 * Call `restore` on the client only (after mount), so the server render and hydration see the same empty form.
 */
export function useFormDraft(slug: string, version: number | string, options: { delay?: number } = {}) {
  const key = formDraftKey(slug, version)
  const delay = options.delay ?? 500
  /** True after `restore` put saved answers back, until `clear`. */
  const restored = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: (() => void) | undefined

  function cancel() {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    pending = undefined
  }

  /** Runs a pending write at once (the page is closing, the form unmounts). */
  function flush() {
    pending?.()
  }

  /** Copies saved answers into `state`. Returns whether anything came back. */
  function restore(definition: Definition, state: Record<string, unknown>): boolean {
    try {
      const draft = parseFormDraft(storage()?.getItem(key))
      restored.value = !!draft && applyFormDraft(definition, state, draft.answers) > 0
    }
    catch {
      restored.value = false
    }
    return restored.value
  }

  /** Writes the answers now; with nothing worth keeping it removes the draft instead. */
  function write(definition: Definition, state: Record<string, unknown>) {
    cancel()
    try {
      const answers = formDraftAnswers(definition, state)
      if (Object.keys(answers).length) storage()?.setItem(key, JSON.stringify({ savedAt: new Date().toISOString(), answers }))
      else storage()?.removeItem(key)
    }
    catch {
      // Full or blocked storage: the form keeps working without a draft.
    }
  }

  /** Saves the answers after `delay` ms of quiet; a newer call replaces a pending one. */
  function save(definition: Definition, state: Record<string, unknown>) {
    cancel()
    pending = () => write(definition, state)
    timer = setTimeout(pending, delay)
  }

  /** Drops the draft and any pending write (after a submit, or when the visitor clears the form). */
  function clear() {
    cancel()
    restored.value = false
    try {
      storage()?.removeItem(key)
    }
    catch {
      // Nothing to remove when storage is unavailable.
    }
  }

  // A reload or a closed tab right after typing still keeps the last answers.
  if (typeof window !== 'undefined') window.addEventListener('pagehide', flush)
  if (getCurrentScope()) {
    onScopeDispose(() => {
      flush()
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', flush)
    })
  }

  return { key, restored, restore, save, write, flush, clear }
}
