import { translate } from '@frigear-nu/ui/translated'
import type { FormDefinition } from '../../types'
import { isAnswerField, resolveVisibility } from './conditions'
import { repeatRows } from './repeat'
import { formatValue } from './template'

function csvCell(value: string) {
  // A quoted CSV cell may still be interpreted as a formula by a spreadsheet.
  const text = /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(value) ? '\'' + value : value
  return `"${text.replaceAll('"', '""')}"`
}

export function submissionCsv(definition: FormDefinition, answers: Record<string, unknown>, locale: string) {
  const fields = resolveVisibility(definition, answers).flatMap(step => step.fields).filter(isAnswerField)
  const rows = fields.flatMap((field) => {
    const value = answers[field.key]
    const label = translate(field.label, locale) || field.key
    if (field.type !== 'repeat') return [[field.key, label, formatValue(field, value, locale)]]
    const children = field.repeat?.fields.filter(isAnswerField) ?? []
    return repeatRows(value).flatMap((row, index) => children.map(child => [
      `${field.key}.${index + 1}.${child.key}`,
      `${label} (${index + 1}) · ${translate(child.label, locale) || child.key}`,
      formatValue(child, row[child.key], locale),
    ]))
  })
  return [['Field', 'Label', 'Answer'], ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
