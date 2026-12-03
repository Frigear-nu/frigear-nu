import type { FormField, RepeatField } from '../../types'
import { isAnswerField } from './conditions'

export const repeatFieldTypes = ['text', 'textarea', 'email', 'tel', 'number', 'date', 'select', 'radio', 'checkbox', 'file', 'markdown'] as const satisfies readonly RepeatField['type'][]
export const MAX_REPEAT_ROWS = 50
export const MAX_REPEAT_FIELDS = 20

export function repeatLimits(field: Pick<FormField, 'required' | 'repeat'>) {
  return {
    min: Math.max(field.required ? 1 : 0, field.repeat?.minRows ?? 0),
    max: field.repeat?.maxRows ?? MAX_REPEAT_ROWS,
  }
}

export function emptyRepeatRow(fields: readonly RepeatField[]): Record<string, unknown> {
  return Object.fromEntries(fields.filter(isAnswerField).map(field => [
    field.key, field.type === 'file' ? [] : field.type === 'checkbox' ? false : undefined,
  ]))
}

export function repeatFieldPath(group: string, index: number, key: string): string {
  return `${group}.${index}.${key}`
}

export function isRepeatRow(row: unknown): row is Record<string, unknown> {
  return row !== null && typeof row === 'object' && !Array.isArray(row)
}

export function repeatRows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRepeatRow) : []
}
