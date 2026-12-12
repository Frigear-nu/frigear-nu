import { apiError } from '@frigear-nu/module-kit/server'
import { donationAmountOre, donationInput } from '../../shared/donations'
import type { DonationInput } from '../../shared/donations'

const requiredColumns = ['recipientName', 'amountDkk', 'donatedOn']
const optionalColumns = ['recipientUrl', 'recipientLogoUrl', 'operationId', 'note', 'public']
const maxRows = 1000

function invalidCsv(message: string, row?: number) {
  return apiError(400, 'donations_invalid_csv', message, { row })
}

export function parseDonationsCsv(source: string): DonationInput[] {
  const csv = source.replace(/^\uFEFF/, '')
  // Headers contain only known column names. A semicolon is common in exports from Danish Excel.
  const separator = csv.split(/[\r\n]/, 1)[0]?.includes(';') ? ';' : ','
  const cell = new RegExp(`(?:"((?:[^"]|"")*)"|([^"${separator}\\r\\n]*))(${separator}|\\r\\n|[\\r\\n]|$)`, 'y')
  let row: string[] = []
  let rowNumber = 1
  let columns: string[] | undefined
  const inputs: DonationInput[] = []

  for (;;) {
    const match = cell.exec(csv)
    if (!match) throw invalidCsv(`Invalid CSV at row ${rowNumber}.`, rowNumber)
    row.push((match[1]?.replaceAll('""', '"') ?? match[2] ?? '').trim())
    const end = match[3]
    if (end === separator) continue

    if (!columns) {
      columns = row
      if (new Set(columns).size !== columns.length
        || !requiredColumns.every(name => columns?.includes(name))
        || columns.some(name => !requiredColumns.includes(name) && !optionalColumns.includes(name))) {
        throw invalidCsv('Use the column names from the donation import template.', rowNumber)
      }
    } else if (row.some(Boolean)) {
      if (row.length !== columns.length) throw invalidCsv(`Wrong number of columns at row ${rowNumber}.`, rowNumber)
      if (inputs.length === maxRows) throw invalidCsv(`Import at most ${maxRows} donations at a time.`)
      const header = columns
      const value = (name: string) => row[header.indexOf(name)] ?? ''
      const visibility = value('public').toLowerCase()
      const result = donationInput.safeParse({
        recipientName: value('recipientName'),
        amountOre: donationAmountOre(value('amountDkk')),
        donatedOn: value('donatedOn'),
        recipientUrl: value('recipientUrl') || null,
        recipientLogoUrl: value('recipientLogoUrl') || null,
        operationId: value('operationId') || null,
        note: value('note') || null,
        public: visibility === 'true',
      })
      if (visibility && visibility !== 'true' && visibility !== 'false') {
        throw invalidCsv(`Row ${rowNumber}: public must be true, false or empty.`, rowNumber)
      }
      if (!result.success) {
        const field = result.error.issues[0]?.path[0]
        throw invalidCsv(`Row ${rowNumber}: check ${field === 'amountOre' ? 'amountDkk' : String(field)}.`, rowNumber)
      }
      inputs.push(result.data)
    }

    if (!end || cell.lastIndex === csv.length) break
    rowNumber++
    row = []
  }

  if (!inputs.length) throw invalidCsv('The file has no donations to import.')
  return inputs
}
