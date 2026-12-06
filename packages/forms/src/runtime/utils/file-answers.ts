import type { FormField } from '../../types'
import { isRepeatRow, repeatFieldPath, repeatLimits } from './repeat'

/** File keys are used in multipart part names and stored attachment metadata. Row indexes are zero-based. */
export function mapFileAnswer(field: FormField, value: unknown, map: (key: string, value: unknown) => unknown): unknown {
  if (field.type === 'file') return map(field.key, value)
  if (field.type !== 'repeat' || !Array.isArray(value)) return value

  const files = field.repeat?.fields.filter(child => child.type === 'file')
  if (!files?.length) return value
  const { max } = repeatLimits(field)
  return value.map((row: unknown, index) => {
    // Keep malformed rows and their indexes intact so the schema can reject them.
    if (index >= max || !isRepeatRow(row)) return row
    const mapped = { ...row }
    for (const file of files) {
      mapped[file.key] = map(repeatFieldPath(field.key, index, file.key), row[file.key])
    }
    return mapped
  })
}
