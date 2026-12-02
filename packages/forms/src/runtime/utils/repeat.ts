import type { FormField, RepeatField } from '../../types'

export const repeatFieldTypes = ['text', 'email', 'tel', 'number', 'textarea', 'select', 'radio', 'checkbox', 'date'] as const
export const MAX_REPEAT_ROWS = 50
export const MAX_REPEAT_FIELDS = 20

export function repeatLimits(field: Pick<FormField, 'required' | 'repeat'>) {
  return {
    min: Math.max(field.required ? 1 : 0, field.repeat?.minRows ?? 0),
    max: field.repeat?.maxRows ?? MAX_REPEAT_ROWS,
  }
}

export function emptyRepeatRow(fields: readonly RepeatField[]): Record<string, unknown> {
  return Object.fromEntries(fields.map(field => [field.key, field.type === 'checkbox' ? false : undefined]))
}

export function repeatRows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object' && !Array.isArray(row))
    : []
}
