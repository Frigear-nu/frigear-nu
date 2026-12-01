import { db, schema } from '@nuxthub/db'
import { eq, inArray, sql } from 'drizzle-orm'
import { apiError, chunkParams, inChunks, newId } from '@frigear-nu/module-kit/server'
import { normalizeUserPeopleNumber } from '@frigear-nu/users/api'
import {
  OPERATION_WRISTBAND_IMPORT_ACTIONS,
  OPERATION_WRISTBAND_NUMBER_MAX_LENGTH,
  OperationWristbandCsvError,
  isOperationWristbandNfcUid,
  normalizeOperationWristbandNfcUid,
  normalizeOperationWristbandNumber,
  parseOperationWristbandCsv,
} from '../../utils/wristbands'
import type { OperationWristbandCsvRow } from '../../utils/wristbands'
import type { OperationWristbandImportAction, OperationWristbandImportResult, OperationWristbandImportRow } from '../../../types'
import type { OperationWristbandRow } from './operation-wristbands'
import { sealOperationWristbandColumns, sealPendingOperationWristbands } from './operation-wristbands'
import { hashOperationWristbandValue, operationWristbandKeys } from './operation-wristband-crypto'
import type { OperationWristbandKeys } from './operation-wristband-crypto'

// The CSV import of wristbands: every row is matched to a person and classified (`create`, `replace`, `unchanged`,
// `unmatched`, `ambiguous`, `conflict`, `invalid`); a commit writes only the `create` and `replace` rows. Every lookup
// goes in D1-sized chunks (`inChunks`), so a file of 5,000 rows stays under the 100 bound parameters per statement.
// Stored numbers and UIDs are encrypted: the file's values are compared with the bands' through their hashes.

type Planned = OperationWristbandImportRow & {
  /** The person's active band that a `replace` row marks lost. */
  replaces?: string
  /** The hashes of the row's number and UID (rows that are not `invalid`). */
  numberHash?: string
  nfcUidHash?: string | null
}

const emptyCounts = () => Object.fromEntries(OPERATION_WRISTBAND_IMPORT_ACTIONS.map(action => [action, 0])) as Record<OperationWristbandImportAction, number>

/** The users of `ids` that exist. */
async function existingUserIds(ids: number[]): Promise<Set<number>> {
  const rows = await inChunks(ids, part => db.select({ id: schema.users.id }).from(schema.users).where(inArray(schema.users.id, part)))
  return new Set(rows.map(row => Number(row.id)))
}

/** User ids by normalised email: the stored (normalised) address first, then `lower(email)` for older mixed-case rows. */
async function usersByEmail(emails: string[]): Promise<Map<string, number>> {
  const found = new Map<string, number>()
  const exact = await inChunks(emails, part => db.select({ id: schema.users.id, email: schema.users.email }).from(schema.users).where(inArray(schema.users.email, part)))
  for (const row of exact) found.set(row.email.toLowerCase(), Number(row.id))
  const missing = emails.filter(email => !found.has(email))
  if (missing.length) {
    const legacy = await inChunks(missing, part => db.select({ id: schema.users.id, email: schema.users.email }).from(schema.users).where(inArray(sql`lower(${schema.users.email})`, part)))
    for (const row of legacy) if (!found.has(row.email.toLowerCase())) found.set(row.email.toLowerCase(), Number(row.id))
  }
  return found
}

/** User ids by people number: more than one is `ambiguous` (the number is typed by the people themselves). */
async function usersByPeopleNumber(numbers: string[]): Promise<Map<string, number[]>> {
  const rows = await inChunks(numbers, part => db.select({ id: schema.users.id, peopleNumber: schema.users.peopleNumber }).from(schema.users).where(inArray(schema.users.peopleNumber, part)))
  const found = new Map<string, number[]>()
  for (const row of rows) {
    if (!row.peopleNumber) continue
    found.set(row.peopleNumber, [...(found.get(row.peopleNumber) ?? []), Number(row.id)])
  }
  return found
}

/** The rows' cleaned values, or why a row cannot be used. */
function cleanRow(row: OperationWristbandCsvRow) {
  const number = normalizeOperationWristbandNumber(row.number)
  const rawNfc = normalizeOperationWristbandNfcUid(row.nfcUid)
  const nfcUid = rawNfc || null
  const email = row.email.trim().toLowerCase()
  const peopleNumber = normalizeUserPeopleNumber(row.peopleNumber) ?? ''
  const userIdText = row.userId.trim()
  const userId = userIdText ? Number(userIdText) : null
  let reason: string | null = null
  if (!number) reason = 'number_missing'
  else if (number.length > OPERATION_WRISTBAND_NUMBER_MAX_LENGTH) reason = 'number_too_long'
  else if (nfcUid && !isOperationWristbandNfcUid(nfcUid)) reason = 'nfc_invalid'
  else if (userIdText && (!Number.isSafeInteger(userId) || userId! <= 0)) reason = 'user_id_invalid'
  else if (!userIdText && !email && !peopleNumber) reason = 'identity_missing'
  return { number, nfcUid, email, peopleNumber, userId: reason === 'user_id_invalid' ? null : userId, reason }
}

/** The lookup hashes of a clean row's number and UID. */
async function hashRow(keys: OperationWristbandKeys, operationId: string, row: { number: string, nfcUid: string | null }) {
  return {
    numberHash: await hashOperationWristbandValue(keys, operationId, 'number', row.number),
    nfcUidHash: row.nfcUid ? await hashOperationWristbandValue(keys, operationId, 'nfcUid', row.nfcUid) : null,
  }
}

/** Reads the CSV, or 400 `invalid_csv` with the reason in `data.reason`. */
function readCsv(csv: string) {
  try {
    return parseOperationWristbandCsv(csv)
  }
  catch (error) {
    if (error instanceof OperationWristbandCsvError) throw apiError(400, 'invalid_csv', error.message, { reason: error.code })
    throw error
  }
}

/**
 * Classifies every row of `csv` for `operationId`, and with `dryRun: false` writes the clean ones (`create` and
 * `replace`, `source: 'import'`). 400 `invalid_csv` for a file without the needed columns or with more than 5,000 rows.
 */
export async function importOperationWristbands(operationId: string, csv: string, options: { dryRun: boolean, createdBy: number | null }): Promise<OperationWristbandImportResult> {
  const { rows: csvRows } = readCsv(csv)
  await sealPendingOperationWristbands(operationId)
  const keys = csvRows.length ? await operationWristbandKeys() : undefined
  const cleaned = await Promise.all(csvRows.map(async (row) => {
    const values = cleanRow(row)
    const hashes = keys && !values.reason ? await hashRow(keys, operationId, values) : { numberHash: undefined, nfcUidHash: undefined }
    return { line: row.line, ...values, ...hashes }
  }))

  // --- Who is meant --------------------------------------------------------------------------------------------------
  const ids = [...new Set(cleaned.flatMap(row => !row.reason && row.userId !== null ? [row.userId] : []))]
  const emails = [...new Set(cleaned.flatMap(row => !row.reason && row.userId === null && row.email ? [row.email] : []))]
  const peopleNumbers = [...new Set(cleaned.flatMap(row => !row.reason && row.userId === null && !row.email && row.peopleNumber ? [row.peopleNumber] : []))]
  const [knownIds, byEmail, byPeopleNumber, bands] = await Promise.all([
    existingUserIds(ids),
    usersByEmail(emails),
    usersByPeopleNumber(peopleNumbers),
    db.select().from(schema.operationWristbands).where(eq(schema.operationWristbands.operationId, operationId)),
  ])

  const activeByUser = new Map<number, OperationWristbandRow>()
  const byNumber = new Map<string, OperationWristbandRow>()
  const byNfc = new Map<string, OperationWristbandRow>()
  for (const band of bands) {
    if (band.status === 'active') activeByUser.set(band.userId, band)
    if (band.numberHash) byNumber.set(band.numberHash, band)
    if (band.nfcUidHash) byNfc.set(band.nfcUidHash, band)
  }

  // --- Each row on its own -------------------------------------------------------------------------------------------
  const planned: Planned[] = cleaned.map((row) => {
    const base: Planned = { line: row.line, action: 'invalid', reason: row.reason, userId: null, name: null, email: null, number: row.number, nfcUid: row.nfcUid }
    if (row.reason) return base
    let userId: number | null
    if (row.userId !== null) userId = knownIds.has(row.userId) ? row.userId : null
    else if (row.email) userId = byEmail.get(row.email) ?? null
    else {
      const matches = byPeopleNumber.get(row.peopleNumber) ?? []
      if (matches.length > 1) return { ...base, action: 'ambiguous', reason: 'people_number_shared' }
      userId = matches[0] ?? null
    }
    if (userId === null) return { ...base, action: 'unmatched', reason: 'user_not_found' }

    const withUser = { ...base, userId, numberHash: row.numberHash, nfcUidHash: row.nfcUidHash }
    const active = activeByUser.get(userId)
    if (active && active.numberHash === row.numberHash) {
      // The band the person wears: unchanged unless the file gives it another UID (edit that band by hand).
      if (!row.nfcUidHash || row.nfcUidHash === active.nfcUidHash) return { ...withUser, action: 'unchanged', reason: null }
      return { ...withUser, action: 'conflict', reason: 'nfc_differs' }
    }
    if (row.numberHash && byNumber.has(row.numberHash)) return { ...withUser, action: 'conflict', reason: 'number_taken' }
    if (row.nfcUidHash && byNfc.has(row.nfcUidHash)) return { ...withUser, action: 'conflict', reason: 'nfc_taken' }
    return active
      ? { ...withUser, action: 'replace', reason: null, replaces: active.id }
      : { ...withUser, action: 'create', reason: null }
  })

  // --- The file against itself: a number, UID or person twice is a conflict on every row that names it ---------------
  const applying = planned.filter(row => row.action === 'create' || row.action === 'replace')
  const counted = (key: (row: Planned) => string | null) => {
    const counts = new Map<string, number>()
    for (const row of applying) {
      const value = key(row)
      if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    return counts
  }
  const numbers = counted(row => row.number)
  const nfcs = counted(row => row.nfcUid)
  const people = counted(row => String(row.userId))
  for (const row of applying) {
    if ((numbers.get(row.number) ?? 0) > 1 || (row.nfcUid && (nfcs.get(row.nfcUid) ?? 0) > 1) || (people.get(String(row.userId)) ?? 0) > 1) {
      row.action = 'conflict'
      row.reason = 'duplicate_in_file'
      delete row.replaces
    }
  }

  // --- Names for the preview -----------------------------------------------------------------------------------------
  const refs = await loadUserRefs(planned.flatMap(row => row.userId === null ? [] : [row.userId]))
  for (const row of planned) {
    const ref = row.userId === null ? undefined : refs.get(row.userId)
    row.name = ref?.name ?? null
    row.email = ref?.email ?? null
  }

  const counts = emptyCounts()
  for (const row of planned) counts[row.action]++

  let applied = 0
  if (!options.dryRun && keys) applied = await applyOperationWristbandImport(operationId, planned, options.createdBy, keys)

  return {
    dryRun: options.dryRun,
    rows: planned.map(({ replaces: _replaces, numberHash: _numberHash, nfcUidHash: _nfcUidHash, ...row }) => row),
    counts,
    applied,
  }
}

/**
 * Writes the `create` and `replace` rows: the replaced bands become `lost` first (`revokedBy` the importing user,
 * `revokedReason: 'replaced'`), then the new bands go in.
 */
async function applyOperationWristbandImport(operationId: string, planned: Planned[], createdBy: number | null, keys: OperationWristbandKeys): Promise<number> {
  const table = schema.operationWristbands
  const rows = planned.filter(row => row.action === 'create' || row.action === 'replace')
  if (!rows.length) return 0
  const now = new Date()
  const replaced = rows.flatMap(row => row.replaces ? [row.replaces] : [])
  // A few bound parameters for the values, the rest for the ids.
  for (const part of chunkParams(replaced, 80)) {
    await db.update(table).set({ status: 'lost', revokedAt: now, revokedBy: createdBy, revokedReason: 'replaced', updatedAt: now }).where(inArray(table.id, part))
  }
  const values = await Promise.all(rows.map(async row => ({ row, sealed: await sealOperationWristbandColumns(keys, operationId, { number: row.number, nfcUid: row.nfcUid }) })))
  // Fourteen columns a row: seven rows a statement stay under D1's 100 bound parameters.
  for (const part of chunkParams(values, 7)) {
    await db.insert(table).values(part.map(({ row, sealed }) => ({
      id: newId('owb'),
      operationId,
      userId: row.userId!,
      number: sealed.number!,
      numberHash: sealed.numberHash!,
      nfcUid: sealed.nfcUid ?? null,
      nfcUidHash: sealed.nfcUidHash ?? null,
      status: 'active',
      note: null,
      source: 'import',
      createdBy,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
    })))
  }
  return rows.length
}
