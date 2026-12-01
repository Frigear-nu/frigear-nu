// Pure wristband helpers, shared by the routes and the forms: the statuses, the NFC UID rule and the CSV reader of the
// import. Safe to import from the Vue app as well as Nitro code.
import type { OperationWristbandImportAction, OperationWristbandRevokedReason, OperationWristbandSource, OperationWristbandStatus } from '../../types'

/** Every wristband status. */
export const OPERATION_WRISTBAND_STATUSES = ['active', 'lost', 'revoked'] as const satisfies readonly OperationWristbandStatus[]

/** The English label of each status: the fallback of `operations.wristbands.statuses.<status>`. */
export const OPERATION_WRISTBAND_STATUS_LABELS: Readonly<Record<OperationWristbandStatus, string>> = {
  active: 'Active',
  lost: 'Lost',
  revoked: 'Revoked',
}

/**
 * The English line of who took a band out of use, by reason (`{name}` the staff member, `{date}` when): the fallback of
 * `operations.wristbands.revokedBy.<reason>`.
 */
export const OPERATION_WRISTBAND_REVOKED_BY_LABELS: Readonly<Record<OperationWristbandRevokedReason, string>> = {
  lost: 'Marked lost by {name} · {date}',
  revoked: 'Revoked by {name} · {date}',
  replaced: 'Replaced by {name} · {date}',
  taken_over: 'Taken over by {name} · {date}',
}

/** Every way a band is added. */
export const OPERATION_WRISTBAND_SOURCES = ['manual', 'import', 'self', 'station'] as const satisfies readonly OperationWristbandSource[]

/** The English label of each source: the fallback of `operations.wristbands.sources.<source>`. */
export const OPERATION_WRISTBAND_SOURCE_LABELS: Readonly<Record<OperationWristbandSource, string>> = {
  manual: 'Added by staff',
  import: 'Imported',
  self: 'Self-registered',
  station: 'Paired at a station',
}

/** Every import row action, in the order the preview counts them. */
export const OPERATION_WRISTBAND_IMPORT_ACTIONS = ['create', 'replace', 'unchanged', 'unmatched', 'ambiguous', 'conflict', 'invalid'] as const satisfies readonly OperationWristbandImportAction[]

/** The longest printed number. */
export const OPERATION_WRISTBAND_NUMBER_MAX_LENGTH = 64

/** The longest note. */
export const OPERATION_WRISTBAND_NOTE_MAX_LENGTH = 500

/** The most rows one import takes. */
export const OPERATION_WRISTBAND_IMPORT_MAX_ROWS = 5000

/** The lengths of an NFC UID in hex: 4, 7 or 10 bytes (single, double and triple size UIDs). */
const NFC_UID_LENGTHS = new Set([8, 14, 20])

/**
 * An NFC UID as stored: separators (spaces, colons, dashes, dots) dropped and uppercased, so `04:a2:2b:1c` is
 * `04A22B1C`. Does not check it: see {@link isOperationWristbandNfcUid}.
 */
export const normalizeOperationWristbandNfcUid = (value: string): string => value.replace(/[\s:.-]/g, '').toUpperCase()

/** Whether `value` is a stored NFC UID: uppercase hex, 8, 14 or 20 characters. */
export const isOperationWristbandNfcUid = (value: string): boolean => /^[0-9A-F]+$/.test(value) && NFC_UID_LENGTHS.has(value.length)

/** The printed number as stored: trimmed. */
export const normalizeOperationWristbandNumber = (value: string): string => value.trim()

/** The last 4 characters of an NFC UID, what the person is shown of it. */
export const operationWristbandNfcLast4 = (nfcUid: string | null | undefined): string | null => nfcUid ? nfcUid.slice(-4) : null

/** The last 4 characters of a printed number. */
export const operationWristbandNumberLast4 = (number: string): string => number.slice(-4)

/** One data row of a wristband CSV: the raw (trimmed) cells, `''` when the column is missing or empty. */
export type OperationWristbandCsvRow = {
  /** The line in the file: the header is line 1. */
  line: number
  email: string
  peopleNumber: string
  userId: string
  number: string
  nfcUid: string
}

export type OperationWristbandCsv = {
  rows: OperationWristbandCsvRow[]
  /** The columns the header names (by their canonical key). */
  columns: Array<keyof Omit<OperationWristbandCsvRow, 'line'>>
}

/** Header names, folded (lowercase, letters and digits only), to the column they mean. */
const HEADER_ALIASES: Record<string, keyof Omit<OperationWristbandCsvRow, 'line'>> = {
  email: 'email',
  emailaddress: 'email',
  mail: 'email',
  peoplenumber: 'peopleNumber',
  personnumber: 'peopleNumber',
  userid: 'userId',
  user: 'userId',
  number: 'number',
  wristband: 'number',
  wristbandnumber: 'number',
  bandnumber: 'number',
  nfcuid: 'nfcUid',
  nfc: 'nfcUid',
  uid: 'nfcUid',
}

/** Splits CSV text into records of cells: quoted cells (`"a, ""b"""`), CRLF or LF line ends, the given delimiter. */
function splitCsv(text: string, delimiter: string): string[][] {
  const records: string[][] = []
  let record: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"'
          index++
        }
        else {
          quoted = false
        }
      }
      else {
        cell += char
      }
      continue
    }
    if (char === '"' && cell === '') quoted = true
    else if (char === delimiter) {
      record.push(cell)
      cell = ''
    }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++
      record.push(cell)
      records.push(record)
      record = []
      cell = ''
    }
    else cell += char
  }
  if (cell !== '' || record.length) {
    record.push(cell)
    records.push(record)
  }
  return records
}

/** The delimiter of the header line: `;` (spreadsheets in Danish), a tab, or `,`. */
function detectDelimiter(headerLine: string): string {
  const counts = [';', '\t', ','].map(delimiter => [delimiter, headerLine.split(delimiter).length - 1] as const)
  const [best] = [...counts].sort((a, b) => b[1] - a[1])
  return best && best[1] > 0 ? best[0] : ','
}

/** Thrown by {@link parseOperationWristbandCsv} for a file it cannot read: `code` names what is wrong. */
export class OperationWristbandCsvError extends Error {
  constructor(readonly code: 'empty' | 'missing_number_column' | 'missing_identity_column' | 'too_many_rows', message: string) {
    super(message)
  }
}

/**
 * Reads a wristband CSV: a header line naming the columns (`email`, `peopleNumber` or `userId`, at least one of them;
 * `number`; `nfcUid` optional; case, spaces and underscores in the names do not matter), then one band per line.
 * Comma, semicolon or tab separated. Blank lines are skipped. Throws {@link OperationWristbandCsvError}.
 */
export function parseOperationWristbandCsv(text: string, options: { maxRows?: number } = {}): OperationWristbandCsv {
  const body = text.replace(/^\uFEFF/, '')
  const firstLine = body.split(/\r?\n/).find(line => line.trim()) ?? ''
  if (!firstLine) throw new OperationWristbandCsvError('empty', 'The file is empty.')
  const records = splitCsv(body, detectDelimiter(firstLine))
  // The line number of each record: a quoted cell may span lines, so count them as the records go.
  let line = 0
  const numbered = records.map((cells) => {
    line++
    const at = line
    line += cells.reduce((extra, cell) => extra + (cell.match(/\n/g)?.length ?? 0), 0)
    return { line: at, cells }
  }).filter(({ cells }) => cells.some(cell => cell.trim()))

  const [header, ...data] = numbered
  if (!header) throw new OperationWristbandCsvError('empty', 'The file is empty.')
  const keys = header.cells.map(cell => HEADER_ALIASES[cell.toLowerCase().replace(/[^a-z0-9]/g, '')])
  const columns = [...new Set(keys.filter(key => key !== undefined))]
  if (!columns.includes('number')) throw new OperationWristbandCsvError('missing_number_column', 'The file has no "number" column.')
  if (!columns.some(key => key === 'email' || key === 'peopleNumber' || key === 'userId')) {
    throw new OperationWristbandCsvError('missing_identity_column', 'The file needs an "email", "peopleNumber" or "userId" column.')
  }
  const maxRows = options.maxRows ?? OPERATION_WRISTBAND_IMPORT_MAX_ROWS
  if (data.length > maxRows) throw new OperationWristbandCsvError('too_many_rows', `The file has more than ${maxRows} rows.`)

  const rows = data.map(({ line, cells }) => {
    const row: OperationWristbandCsvRow = { line, email: '', peopleNumber: '', userId: '', number: '', nfcUid: '' }
    keys.forEach((key, index) => {
      // The first column of a kind wins when the header names one twice.
      if (key && !row[key]) row[key] = (cells[index] ?? '').trim()
    })
    return row
  })
  return { rows, columns }
}
