/**
 * One CSV cell. A value a spreadsheet would run as a formula (starting with `=`, `+`, `-` or `@`, also after leading
 * whitespace, or starting with a tab or line break) gets a leading `'`, so opening an export never runs what someone
 * typed into a field (CSV injection). A cell holding a quote, a comma or a line break is quoted, its quotes doubled.
 * `null` and `undefined` are an empty cell.
 */
export function csvCell(value: string | number | boolean | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = /^[\t\r\n]|^\s*[=+\-@]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/**
 * A CSV document from rows of values (the header row first): every value through `csvCell`, cells joined by commas,
 * rows ended by CRLF (RFC 4180). It starts with a UTF-8 byte order mark, so Excel reads `æøå` correctly; pass
 * `{ bom: false }` to leave it out. Send it with `content-type: text/csv; charset=utf-8`.
 *
 *     setResponseHeaders(event, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="members.csv"', 'cache-control': 'no-store' })
 *     return toCsv([['Name', 'Email'], ...rows.map(row => [row.name, row.email])])
 */
export function toCsv(rows: Iterable<ReadonlyArray<string | number | boolean | null | undefined>>, options: { bom?: boolean } = {}): string {
  let body = options.bom === false ? '' : '﻿'
  for (const row of rows) body += `${row.map(csvCell).join(',')}\r\n`
  return body
}
