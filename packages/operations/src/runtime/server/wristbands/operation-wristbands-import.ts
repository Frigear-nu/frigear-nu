import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { eq, inArray, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { apiError, chunkParams, newId } from '@frigear-nu/module-kit/server'
import {
  OPERATION_WRISTBAND_IMPORT_ACTIONS,
  OPERATION_WRISTBAND_NUMBER_MAX_LENGTH,
  OperationWristbandCsvError,
  foldOperationWristbandCsvHeader,
  isOperationWristbandNfcUid,
  normalizeOperationWristbandNfcUid,
  normalizeOperationWristbandNumber,
  parseOperationWristbandCsv,
} from '../../utils/wristbands'
import type { OperationWristbandCsv, OperationWristbandCsvRow } from '../../utils/wristbands'
import type { OperationWristbandIdentity, OperationWristbandImportAction, OperationWristbandImportResult, OperationWristbandImportRow } from '../../../types'
import type { OperationWristbandRow } from './operation-wristbands'
import { sealOperationWristbandColumns, sealPendingOperationWristbands } from './operation-wristbands'
import { hashOperationWristbandValue, operationWristbandKeys } from './operation-wristband-crypto'
import type { OperationWristbandKeys } from './operation-wristband-crypto'

// The CSV import of wristbands: every row is matched to a person and classified (`create`, `replace`, `unchanged`,
// `unmatched`, `ambiguous`, `conflict`, `invalid`); a commit writes only the `create` and `replace` rows. People are
// found by user id, then email, then the app's identity columns (`operations:wristbands:identities`), all in one users
// query (in D1-sized chunks, so a file of 5,000 rows stays under the 100 bound parameters per statement).
// Stored numbers and UIDs are encrypted: the file's values are compared with the bands' through their hashes.

type Planned = OperationWristbandImportRow & {
  /** The person's active band that a `replace` row marks lost. */
  replaces?: string
  /** The hashes of the row's number and UID (rows that are not `invalid`). */
  numberHash?: string
  nfcUidHash?: string | null
}

/** A loaded user: every `users` column but the credentials. */
type LoadedUser = Record<string, unknown> & { id: number, name: string | null, email: string }

const emptyCounts = () => Object.fromEntries(OPERATION_WRISTBAND_IMPORT_ACTIONS.map(action => [action, 0])) as Record<OperationWristbandImportAction, number>

/** The app's identity columns, asked once per import. */
async function operationWristbandIdentities(event: H3Event | undefined, operationId: string): Promise<OperationWristbandIdentity[]> {
  const identities: OperationWristbandIdentity[] = []
  await useNitroApp().hooks.callHook('operations:wristbands:identities', { event, operationId, identities })
  return identities
}

/**
 * Which file column each identity reads (the first of its folded aliases, or its own folded `column`, that the header
 * names), or 400 `invalid_csv` (`missing_identity_column`) when the file has no user id, no email and none of them.
 */
function identityColumns(csv: OperationWristbandCsv, identities: OperationWristbandIdentity[]): Array<string | null> {
  const found = identities.map((identity) => {
    const names = [identity.column, ...identity.aliases].map(foldOperationWristbandCsvHeader)
    return names.find(name => csv.extraColumns.includes(name)) ?? null
  })
  if (!csv.columns.some(key => key === 'email' || key === 'userId') && !found.some(Boolean)) {
    throw apiError(400, 'invalid_csv', 'The file needs an "email" or "userId" column, or a column the app finds people by.', { reason: 'missing_identity_column' })
  }
  return found
}

/** One value to look up: a user id, an email, or the value of identity `index`. */
type Term = { kind: 'id', value: number } | { kind: 'email', value: string } | { kind: 'identity', index: number, value: string }

/**
 * The users the file may mean, in one query: `id IN (...) OR email IN (...) OR lower(email) IN (...) OR <identity
 * conditions>`, run once per chunk of the values so each statement stays under D1's bound parameters.
 */
async function loadImportUsers(terms: Term[], identities: OperationWristbandIdentity[]): Promise<LoadedUser[]> {
  const users = new Map<number, LoadedUser>()
  // An email binds twice (the stored address and `lower(email)` for older mixed-case rows).
  for (const part of chunkParams(terms, 40)) {
    const ids = part.flatMap(term => term.kind === 'id' ? [term.value] : [])
    const emails = part.flatMap(term => term.kind === 'email' ? [term.value] : [])
    const conditions: SQL[] = []
    if (ids.length) conditions.push(inArray(schema.users.id, ids))
    if (emails.length) conditions.push(inArray(schema.users.email, emails), inArray(sql`lower(${schema.users.email})`, emails))
    identities.forEach((identity, index) => {
      const values = part.flatMap(term => term.kind === 'identity' && term.index === index ? [term.value] : [])
      if (values.length) conditions.push(identity.where(values))
    })
    const rows = await db.select(usersRowColumns()).from(schema.users).where(or(...conditions))
    for (const row of rows as unknown as LoadedUser[]) users.set(Number(row.id), { ...row, id: Number(row.id) })
  }
  return [...users.values()]
}

/** The rows' cleaned values, or why a row cannot be used. `identities[i]` is the row's value of identity `i`, or `''`. */
function cleanRow(row: OperationWristbandCsvRow, identities: OperationWristbandIdentity[], columns: Array<string | null>) {
  const number = normalizeOperationWristbandNumber(row.number)
  const rawNfc = normalizeOperationWristbandNfcUid(row.nfcUid)
  const nfcUid = rawNfc || null
  const email = row.email.trim().toLowerCase()
  const userIdText = row.userId.trim()
  const userId = userIdText ? Number(userIdText) : null
  // The identity columns under their own key, normalized; the file's other columns as they are.
  const extra: Record<string, string> = Object.fromEntries(Object.entries(row.extra).filter(([name]) => !columns.includes(name)))
  const values = identities.map((identity, index) => {
    const column = columns[index]
    if (!column) return ''
    const raw = row.extra[column] ?? ''
    const value = raw.trim() ? (identity.normalize ? identity.normalize(raw) : raw.trim()) ?? '' : ''
    extra[identity.column] = value
    return value
  })
  let reason: string | null = null
  if (!number) reason = 'number_missing'
  else if (number.length > OPERATION_WRISTBAND_NUMBER_MAX_LENGTH) reason = 'number_too_long'
  else if (nfcUid && !isOperationWristbandNfcUid(nfcUid)) reason = 'nfc_invalid'
  else if (userIdText && (!Number.isSafeInteger(userId) || userId! <= 0)) reason = 'user_id_invalid'
  else if (!userIdText && !email && !values.some(Boolean)) reason = 'identity_missing'
  return { number, nfcUid, email, identities: values, extra, userId: reason === 'user_id_invalid' ? null : userId, reason }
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
export async function importOperationWristbands(operationId: string, csv: string, options: { dryRun: boolean, createdBy: number | null, event?: H3Event }): Promise<OperationWristbandImportResult> {
  const file = readCsv(csv)
  const identities = await operationWristbandIdentities(options.event, operationId)
  const columns = identityColumns(file, identities)
  await sealPendingOperationWristbands(operationId)
  const keys = file.rows.length ? await operationWristbandKeys() : undefined
  const cleaned = await Promise.all(file.rows.map(async (row) => {
    const values = cleanRow(row, identities, columns)
    const hashes = keys && !values.reason ? await hashRow(keys, operationId, values) : { numberHash: undefined, nfcUidHash: undefined }
    return { line: row.line, ...values, ...hashes }
  }))

  // --- Who is meant: one users query for every row's id, email or identity value (the first the row has) -------------
  const terms = new Map<string, Term>()
  for (const row of cleaned) {
    if (row.reason) continue
    if (row.userId !== null) terms.set(`id:${row.userId}`, { kind: 'id', value: row.userId })
    else if (row.email) terms.set(`email:${row.email}`, { kind: 'email', value: row.email })
    else {
      const index = row.identities.findIndex(Boolean)
      if (index >= 0) terms.set(`identity:${index}:${row.identities[index]}`, { kind: 'identity', index, value: row.identities[index]! })
    }
  }
  const [users, bands] = await Promise.all([
    terms.size ? loadImportUsers([...terms.values()], identities) : Promise.resolve<LoadedUser[]>([]),
    db.select().from(schema.operationWristbands).where(eq(schema.operationWristbands.operationId, operationId)),
  ])

  const usersById = new Map(users.map(user => [user.id, user]))
  // By normalised email: the stored (normalised) address wins over an older mixed-case row with the same `lower()`.
  const byEmail = new Map<string, number>()
  for (const user of users) {
    const email = user.email.toLowerCase()
    if (!byEmail.has(email) || user.email === email) byEmail.set(email, user.id)
  }
  // By identity value: more than one user is `ambiguous` (the values are typed by the people themselves).
  const byIdentity = identities.map((identity) => {
    const found = new Map<string, number[]>()
    for (const user of users) {
      const value = identity.key(user)
      if (value) found.set(value, [...(found.get(value) ?? []), user.id])
    }
    return found
  })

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
    const base: Planned = { line: row.line, action: 'invalid', reason: row.reason, userId: null, name: null, email: null, number: row.number, nfcUid: row.nfcUid, extra: row.extra }
    if (row.reason) return base
    let userId: number | null
    if (row.userId !== null) userId = usersById.has(row.userId) ? row.userId : null
    else if (row.email) userId = byEmail.get(row.email) ?? null
    else {
      const index = row.identities.findIndex(Boolean)
      const matches = byIdentity[index]?.get(row.identities[index]!) ?? []
      if (matches.length > 1) return { ...base, action: 'ambiguous', reason: 'identity_shared' }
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

  // --- Names for the preview, from the users already loaded -----------------------------------------------------------
  for (const row of planned) {
    const user = row.userId === null ? undefined : usersById.get(row.userId)
    row.name = user?.name || null
    row.email = user?.email || null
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
