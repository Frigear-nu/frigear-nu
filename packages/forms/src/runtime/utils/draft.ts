import type { FormDefinition, FormField } from '../../types'
import { emptyRepeatRow, repeatLimits, repeatRows } from './repeat'

/** localStorage key of the saved answers of one version of a form. */
export function formDraftKey(slug: string, version: number | string): string {
  return `forms:draft:${slug}:${version}`
}

/** What a draft holds: the answers, and when they were saved (ISO). */
export type FormDraft = { savedAt: string, answers: Record<string, unknown> }

/** Whether a field type can be kept in a draft: files do not fit in localStorage, captcha tokens are single use, markdown holds no answer. */
export const draftableType = (type: FormField['type']) => type !== 'file' && type !== 'captcha' && type !== 'markdown'

/** Draftable types, unless the field opts out (`draft: false`, for sensitive answers such as bank details). */
const draftable = (field: FormField) => draftableType(field.type) && field.draft !== false

/** The same check as `submitAnswers`: an answer made of `File`s goes in a multipart part, never in JSON. */
const isFileList = (value: unknown) => Array.isArray(value) && value.length > 0 && value.every(item => typeof File !== 'undefined' && item instanceof File)

const isEmpty = (value: unknown) => value === undefined || value === null || value === '' || value === false || (Array.isArray(value) && !value.length)

/**
 * The answers worth keeping in a draft: fields that can be restored, without files and without empty answers.
 * Hidden fields are kept too, so an answer comes back when the condition that hid it changes back.
 */
export function formDraftAnswers(definition: Pick<FormDefinition, 'steps'>, state: Record<string, unknown>): Record<string, unknown> {
  const answers: Record<string, unknown> = {}
  for (const step of definition.steps) {
    for (const field of step.fields) {
      const value = state[field.key]
      if (!draftable(field) || isFileList(value) || isEmpty(value)) continue
      if (field.type === 'repeat' && field.repeat) {
        const { fields } = field.repeat
        const rows = repeatRows(value).slice(0, repeatLimits(field).max).map(row =>
          Object.fromEntries(fields.filter(child => draftable(child) && !isEmpty(row[child.key])).map(child => [child.key, row[child.key]])))
        if (rows.some(row => Object.keys(row).length)) answers[field.key] = rows
      }
      else answers[field.key] = value
    }
  }
  return answers
}

/** Reads a stored draft; anything malformed is treated as no draft. */
export function parseFormDraft(raw: string | null | undefined): FormDraft | undefined {
  if (!raw) return undefined
  try {
    const value = JSON.parse(raw) as Partial<FormDraft> | null
    if (!value || typeof value !== 'object' || !value.answers || typeof value.answers !== 'object' || Array.isArray(value.answers)) return undefined
    return { savedAt: typeof value.savedAt === 'string' ? value.savedAt : '', answers: value.answers }
  }
  catch {
    return undefined
  }
}

/** Copies the draft answers into `state`, only for fields the definition still has and a draft may hold. Returns how many. */
export function applyFormDraft(definition: Pick<FormDefinition, 'steps'>, state: Record<string, unknown>, answers: Record<string, unknown>): number {
  const saved = formDraftAnswers(definition, answers)
  let applied = 0
  for (const step of definition.steps) {
    for (const field of step.fields) {
      if (!Object.hasOwn(saved, field.key)) continue
      const value = saved[field.key]
      if (field.type === 'repeat' && field.repeat) {
        const { fields } = field.repeat
        const rows = repeatRows(value).map(row => ({ ...emptyRepeatRow(fields), ...row }))
        while (rows.length < repeatLimits(field).min) rows.push(emptyRepeatRow(fields))
        state[field.key] = rows
      }
      else state[field.key] = value
      applied++
    }
  }
  return applied
}
