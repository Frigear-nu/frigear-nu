import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { apiError, badRequest, inChunks, isUniqueViolation, isoDate, newId, notFound } from '@frigear-nu/module-kit/server'
import {
  OPERATION_WRISTBAND_NOTE_MAX_LENGTH,
  OPERATION_WRISTBAND_NUMBER_MAX_LENGTH,
  isOperationWristbandNfcUid,
  normalizeOperationWristbandNfcUid,
  normalizeOperationWristbandNumber,
  operationWristbandNfcLast4,
  operationWristbandNumberLast4,
} from '../../utils/wristbands'
import { isCurrentOperation } from '../../utils/status'
import type {
  MyOperationWristbandDto,
  OperationStatus,
  OperationWristbandDto,
  OperationWristbandRegisterOption,
  OperationWristbandRevokedReason,
  OperationWristbandSource,
  OperationWristbandStatus,
  Translated,
  UserOperationWristbandDto,
} from '../../../types'
import {
  hashOperationWristbandValue,
  openOperationWristbandValue,
  operationWristbandKeys,
  sealOperationWristbandValue,
} from './operation-wristband-crypto'
import type { OperationWristbandKeys } from './operation-wristband-crypto'

// The wristbands of `@frigear-nu/operations` (only with `@frigear-nu/users`): lookups, the DTOs and the writes the
// routes share. Auto-imported into Nitro, so every export is prefixed `operationWristband` / `OperationWristband`.
//
// The number and the NFC UID are stored encrypted (`operation-wristband-crypto.ts`), with an HMAC of each for lookups
// and the unique indexes. Rows from before encryption hold plain text and no `numberHash`: they are sealed on first
// access (`sealPendingOperationWristbands`), and read as they are until then.

/** A band as stored: `number` and `nfcUid` sealed (or plain text while `numberHash` is null). */
export type OperationWristbandRow = typeof schema.operationWristbands.$inferSelect

type PersonRef = { id: number, name: string | null, nickname: string | null, email: string | null, avatar: string | null }

// --- Input --------------------------------------------------------------------------------------------------------------

/** The printed number: trimmed, 1 to 64 characters. */
export const operationWristbandNumberField = z.string()
  .transform(normalizeOperationWristbandNumber)
  .pipe(z.string().min(1, 'Enter the wristband number.').max(OPERATION_WRISTBAND_NUMBER_MAX_LENGTH))

/** The NFC UID: separators dropped and uppercased, then 8, 14 or 20 hex characters. `''` or `null` clears it. */
export const operationWristbandNfcField = z.union([z.string(), z.null()])
  .transform(value => value === null ? null : normalizeOperationWristbandNfcUid(value) || null)
  .refine(value => value === null || isOperationWristbandNfcUid(value), 'An NFC UID is 8, 14 or 20 hexadecimal characters (0-9, A-F).')

/** A note: trimmed, `''` is `null`. */
export const operationWristbandNoteField = z.union([z.string(), z.null()])
  .transform(value => value?.trim() || null)
  .pipe(z.string().max(OPERATION_WRISTBAND_NOTE_MAX_LENGTH).nullable())

export const operationWristbandCreateSchema = z.object({
  userId: z.number().int().positive(),
  number: operationWristbandNumberField,
  nfcUid: operationWristbandNfcField.optional(),
  note: operationWristbandNoteField.optional(),
  /** The person's active band becomes `lost` instead of a 409 `wristband_active_exists`. */
  replace: z.boolean().optional(),
  /**
   * Takes the number and the UID over from the other bands of the operation that have them (any status, also the
   * person's own): each such band is released (see {@link createOperationWristband}) instead of a 409
   * `wristband_number_taken` / `wristband_nfc_taken`.
   */
  force: z.boolean().optional(),
  /** `station` when staff paired the band in the app (scanned the person's Frigear ID); `manual` by default. */
  source: z.enum(['manual', 'station']).optional(),
})

export const operationWristbandPatchSchema = z.object({
  number: operationWristbandNumberField.optional(),
  nfcUid: operationWristbandNfcField.optional(),
  note: operationWristbandNoteField.optional(),
})

export const operationWristbandRevokeSchema = z.object({
  status: z.enum(['lost', 'revoked']),
})

export const operationWristbandImportSchema = z.object({
  csv: z.string().min(1).max(2_000_000),
  dryRun: z.boolean().default(true),
})

/** What staff send to find whose band a chip or a printed number is: the UID the phone read, or the typed number. */
export const operationWristbandLookupSchema = z.union([
  z.object({ nfcUid: operationWristbandNfcField.refine(value => value !== null, 'Tap the wristband to read its chip.') }),
  z.object({ number: operationWristbandNumberField }),
])

export const operationWristbandParams = z.object({
  id: z.string().trim().min(1),
  wristbandId: z.string().trim().min(1),
})

/**
 * What a person sends to register their own band: the number written on the band and the chip's UID, both required
 * (the phone reads the chip, so a typed number alone cannot claim someone else's band). Staff add a band by number only.
 */
export const operationWristbandRegisterSchema = z.object({
  operationId: z.string().trim().min(1),
  number: operationWristbandNumberField,
  nfcUid: operationWristbandNfcField.refine(value => value !== null, 'Tap your wristband to read its chip.'),
})

// --- Sealing ------------------------------------------------------------------------------------------------------------

/** Whether a row holds sealed values: a row from before encryption has no `numberHash`. */
const isSealedOperationWristband = (row: OperationWristbandRow) => row.numberHash !== null

/** 500 `wristband_unreadable`: a stored band does not open with the server's key (the key was changed). */
const operationWristbandUnreadable = () =>
  apiError(500, 'wristband_unreadable', 'A wristband could not be decrypted: the wristband key of the server has changed.')

/**
 * The stored columns of a number and UID: each sealed with its hash. Only the fields in `values` are returned;
 * `nfcUid: null` clears both UID columns. Values are normalised first.
 */
export async function sealOperationWristbandColumns(keys: OperationWristbandKeys, operationId: string, values: { number?: string, nfcUid?: string | null }) {
  const columns: { number?: string, numberHash?: string, nfcUid?: string | null, nfcUidHash?: string | null } = {}
  if (values.number !== undefined) {
    const number = normalizeOperationWristbandNumber(values.number)
    columns.number = await sealOperationWristbandValue(keys, number, { operationId, field: 'number' })
    columns.numberHash = await hashOperationWristbandValue(keys, operationId, 'number', number)
  }
  if (values.nfcUid !== undefined) {
    const nfcUid = values.nfcUid ? normalizeOperationWristbandNfcUid(values.nfcUid) : null
    columns.nfcUid = nfcUid ? await sealOperationWristbandValue(keys, nfcUid, { operationId, field: 'nfcUid' }) : null
    columns.nfcUidHash = nfcUid ? await hashOperationWristbandValue(keys, operationId, 'nfcUid', nfcUid) : null
  }
  return columns
}

/**
 * Seals the bands still stored in plain text (from before encryption: `numberHash` is null), of one operation or of
 * all. Cheap when there are none (one `IS NULL` query), so the wristband routes call it before they look bands up.
 * Returns how many were sealed. 501 `not_configured` when there are some and no key is set.
 */
export async function sealPendingOperationWristbands(operationId?: string): Promise<number> {
  const table = schema.operationWristbands
  const pending = await db.select().from(table)
    .where(operationId ? and(eq(table.operationId, operationId), isNull(table.numberHash)) : isNull(table.numberHash))
  if (!pending.length) return 0
  const keys = await operationWristbandKeys()
  let sealed = 0
  for (const row of pending) {
    const columns = await sealOperationWristbandColumns(keys, row.operationId, { number: row.number, nfcUid: row.nfcUid })
    try {
      // `numberHash IS NULL` again: a request sealing the same row at the same time wins, nothing is sealed twice.
      const updated = await db.update(table).set(columns).where(and(eq(table.id, row.id), isNull(table.numberHash))).returning({ id: table.id })
      sealed += updated.length
    }
    catch (error) {
      if (!isUniqueViolation(error)) throw error
      console.error(`[operations] wristband ${row.id} could not be sealed: its number or UID clashes with another band`)
    }
  }
  return sealed
}

/**
 * `rows` with their number and UID in plain text, for the DTOs. Rows from before encryption are returned as they
 * are. 500 `wristband_unreadable` when a sealed value does not open (the key changed), 501 without a key.
 */
export async function openOperationWristbandRows(rows: OperationWristbandRow[]): Promise<OperationWristbandRow[]> {
  if (!rows.some(isSealedOperationWristband)) return rows
  const keys = await operationWristbandKeys()
  return Promise.all(rows.map(async (row) => {
    if (!isSealedOperationWristband(row)) return row
    const context = { operationId: row.operationId }
    const number = await openOperationWristbandValue(keys, row.number, { ...context, field: 'number' })
    const nfcUid = row.nfcUid ? await openOperationWristbandValue(keys, row.nfcUid, { ...context, field: 'nfcUid' }) : null
    if (number === null || (row.nfcUid && nfcUid === null)) throw operationWristbandUnreadable()
    return { ...row, number, nfcUid }
  }))
}

// --- DTOs ---------------------------------------------------------------------------------------------------------------

/** The staff view of a band (its values opened: {@link openOperationWristbandRows}), with the person (`null` when the user is gone). */
export function toOperationWristbandDto(row: OperationWristbandRow, person: PersonRef | null | undefined, revokedBy?: PersonRef | null): OperationWristbandDto {
  const ref = (p: PersonRef) => ({ id: p.id, name: p.name, nickname: p.nickname, email: p.email, avatar: p.avatar })
  return {
    id: row.id,
    operationId: row.operationId,
    userId: row.userId,
    user: person ? ref(person) : null,
    number: row.number,
    nfcUid: row.nfcUid ?? null,
    status: row.status as OperationWristbandStatus,
    note: row.note ?? null,
    source: row.source as OperationWristbandSource,
    createdAt: isoDate(row.createdAt),
    createdBy: row.createdBy ?? null,
    revokedAt: isoDate(row.revokedAt),
    revokedBy: row.revokedBy ?? null,
    revokedByUser: revokedBy ? ref(revokedBy) : null,
    revokedReason: (row.revokedReason as OperationWristbandRevokedReason | null) ?? null,
    updatedAt: isoDate(row.updatedAt),
  }
}

/** The staff DTOs of stored `rows` (opened here), with their people (and who revoked them) loaded in one go. */
export async function operationWristbandDtos(rows: OperationWristbandRow[]): Promise<OperationWristbandDto[]> {
  const ids = rows.flatMap(row => row.revokedBy ? [row.userId, row.revokedBy] : [row.userId])
  const [opened, people] = await Promise.all([openOperationWristbandRows(rows), loadUserRefs([...new Set(ids)])])
  return opened.map(row => toOperationWristbandDto(row, people.get(row.userId), row.revokedBy ? people.get(row.revokedBy) : null))
}

/** The staff DTO of one band. */
export async function operationWristbandDto(row: OperationWristbandRow): Promise<OperationWristbandDto> {
  const [dto] = await operationWristbandDtos([row])
  return dto!
}

// --- Lookups ------------------------------------------------------------------------------------------------------------

/**
 * The band of an operation with this printed number or NFC UID (any status), for whoever checks bands at a gate. The
 * value is normalised like stored values (the number trimmed, the UID without separators and uppercased) and found by
 * its hash; an empty or malformed UID finds nothing. The row is returned as stored (sealed): open it with
 * {@link openOperationWristbandRows}. Callers check the band's `status` and their own permissions. 501 without a key.
 */
export async function findOperationWristband(operationId: string, by: { number: string } | { nfcUid: string }): Promise<OperationWristbandRow | undefined> {
  const table = schema.operationWristbands
  await sealPendingOperationWristbands(operationId)
  if ('number' in by) {
    const number = normalizeOperationWristbandNumber(by.number)
    if (!number) return undefined
    const hash = await hashOperationWristbandValue(await operationWristbandKeys(), operationId, 'number', number)
    const [row] = await db.select().from(table).where(and(eq(table.operationId, operationId), eq(table.numberHash, hash))).limit(1)
    return row
  }
  const nfcUid = normalizeOperationWristbandNfcUid(by.nfcUid)
  if (!isOperationWristbandNfcUid(nfcUid)) return undefined
  const hash = await hashOperationWristbandValue(await operationWristbandKeys(), operationId, 'nfcUid', nfcUid)
  const [row] = await db.select().from(table).where(and(eq(table.operationId, operationId), eq(table.nfcUidHash, hash))).limit(1)
  return row
}

/** One band of an operation, or 404 `not_found` (also when it belongs to another operation). */
export async function getOperationWristbandOr404(operationId: string, wristbandId: string): Promise<OperationWristbandRow> {
  const table = schema.operationWristbands
  const [row] = await db.select().from(table).where(and(eq(table.id, wristbandId), eq(table.operationId, operationId))).limit(1)
  if (!row) throw notFound('Wristband not found.')
  return row
}

/** The person's active band at the operation, if any. */
export async function activeOperationWristbandOf(operationId: string, userId: number): Promise<OperationWristbandRow | undefined> {
  const table = schema.operationWristbands
  const [row] = await db.select().from(table)
    .where(and(eq(table.operationId, operationId), eq(table.userId, userId), eq(table.status, 'active')))
    .limit(1)
  return row
}

// --- Checks -------------------------------------------------------------------------------------------------------------

/** 409 `wristband_active_exists`: the person wears a band at this operation already. */
export const operationWristbandActiveExists = (wristbandId: string) =>
  apiError(409, 'wristband_active_exists', 'This person has an active wristband at this operation already. Replace it instead.', { wristbandId })

/**
 * Throws 409 `wristband_number_taken` / `wristband_nfc_taken` when another band of the operation (any status: a lost
 * band keeps its number) has the number or the UID. `exceptId` is the band being edited.
 */
export async function assertOperationWristbandFree(operationId: string, values: { number?: string, nfcUid?: string | null }, exceptId?: string) {
  if (values.number) {
    const holder = await findOperationWristband(operationId, { number: values.number })
    if (holder && holder.id !== exceptId) throw apiError(409, 'wristband_number_taken', 'Another wristband at this operation has this number.', { field: 'number' })
  }
  if (values.nfcUid) {
    const holder = await findOperationWristband(operationId, { nfcUid: values.nfcUid })
    if (holder && holder.id !== exceptId) throw apiError(409, 'wristband_nfc_taken', 'Another wristband at this operation has this NFC UID.', { field: 'nfcUid' })
  }
}

/**
 * Two requests can pass the checks together: the unique indexes decide, and the loser gets the same 409 as the check
 * would have given. Any other database error is rethrown as it is.
 */
export async function rethrowOperationWristbandConflict(error: unknown, operationId: string, values: { userId?: number, number?: string, nfcUid?: string | null }, exceptId?: string): Promise<never> {
  if (!isUniqueViolation(error)) throw error
  await assertOperationWristbandFree(operationId, values, exceptId)
  if (values.userId !== undefined) {
    const active = await activeOperationWristbandOf(operationId, values.userId)
    if (active && active.id !== exceptId) throw operationWristbandActiveExists(active.id)
  }
  throw apiError(409, 'conflict', 'The wristband could not be saved: it clashes with another one.')
}

// --- Writes -------------------------------------------------------------------------------------------------------------

export type OperationWristbandCreateInput = {
  operationId: string
  userId: number
  number: string
  nfcUid?: string | null
  note?: string | null
  replace?: boolean
  /** Take the number and UID over from the bands that have them (see {@link createOperationWristband}). */
  force?: boolean
  source?: OperationWristbandSource
  /** The user adding it; also recorded as `revokedBy` on the bands it replaces or takes over. */
  createdBy?: number | null
}

/**
 * The hash column value of a released band: unique per band, and never the HMAC of a value, so lookups and the unique
 * indexes no longer see the number or UID it had (the sealed value stays, for its history).
 */
const releasedOperationWristbandHash = (wristbandId: string) => `released.${wristbandId}`

/** The other bands of the operation (any status) with this number or UID, each once. */
async function clashingOperationWristbands(operationId: string, values: { number: string, nfcUid?: string | null }) {
  const byNumber = await findOperationWristband(operationId, { number: values.number })
  const byNfc = values.nfcUid ? await findOperationWristband(operationId, { nfcUid: values.nfcUid }) : undefined
  const clashes = new Map<string, { row: OperationWristbandRow, number: boolean, nfcUid: boolean }>()
  if (byNumber) clashes.set(byNumber.id, { row: byNumber, number: true, nfcUid: false })
  if (byNfc) clashes.set(byNfc.id, { row: byNfc, number: clashes.get(byNfc.id)?.number ?? false, nfcUid: true })
  return [...clashes.values()]
}

/**
 * Gives a person a band at an operation. When they wear one already, `replace` marks that one `lost` first (with
 * `revokedAt`, `revokedBy` = `createdBy` and `revokedReason: 'replaced'`); without it the answer is 409
 * `wristband_active_exists`. 400 `user_not_found` for an unknown user, 409 `wristband_number_taken` /
 * `wristband_nfc_taken` when the number or UID is another band's.
 *
 * With `force`, a band that has the number or the UID is released instead: an active one is `revoked` (with
 * `revokedAt`, `revokedBy` and `revokedReason: 'taken_over'`; a band already out of use keeps its own), and the hash of
 * each clashing value is replaced ({@link releasedOperationWristbandHash}), so the value is free while the old band
 * keeps it in its history. When that band is the person's own active band, no `replace` is needed. If the new band then
 * cannot be saved, the released bands are put back.
 */
export async function createOperationWristband(input: OperationWristbandCreateInput): Promise<OperationWristbandRow> {
  const table = schema.operationWristbands
  const people = await loadUserRefs([input.userId])
  if (!people.has(input.userId)) throw badRequest('There is no user with this id.', { field: 'userId', reason: 'user_not_found' })
  const clashes = input.force ? await clashingOperationWristbands(input.operationId, { number: input.number, nfcUid: input.nfcUid }) : []
  const found = await activeOperationWristbandOf(input.operationId, input.userId)
  // Their own band taken over with `force` is released below, not replaced.
  const active = found && !clashes.some(clash => clash.row.id === found.id) ? found : undefined
  if (active && !input.replace) throw operationWristbandActiveExists(active.id)
  if (!input.force) await assertOperationWristbandFree(input.operationId, { number: input.number, nfcUid: input.nfcUid })
  const sealed = await sealOperationWristbandColumns(await operationWristbandKeys(), input.operationId, { number: input.number, nfcUid: input.nfcUid ?? null })

  const now = new Date()
  const revokedBy = input.createdBy ?? null
  for (const clash of clashes) {
    const released = releasedOperationWristbandHash(clash.row.id)
    const wasActive = clash.row.status === 'active'
    await db.update(table).set({
      status: wasActive ? 'revoked' : clash.row.status,
      revokedAt: clash.row.revokedAt ?? now,
      ...(wasActive ? { revokedBy, revokedReason: 'taken_over' } : {}),
      ...(clash.number ? { numberHash: released } : {}),
      ...(clash.nfcUid ? { nfcUidHash: released } : {}),
    }).where(eq(table.id, clash.row.id))
  }
  if (active) await db.update(table).set({ status: 'lost', revokedAt: now, revokedBy, revokedReason: 'replaced' }).where(eq(table.id, active.id))
  try {
    const [row] = await db.insert(table).values({
      id: newId('owb'),
      operationId: input.operationId,
      userId: input.userId,
      number: sealed.number!,
      numberHash: sealed.numberHash!,
      nfcUid: sealed.nfcUid ?? null,
      nfcUidHash: sealed.nfcUidHash ?? null,
      status: 'active',
      note: input.note ?? null,
      source: input.source ?? 'manual',
      createdBy: input.createdBy ?? null,
      createdAt: now,
      updatedAt: now,
    }).returning()
    return row!
  }
  catch (error) {
    // Put the replaced and released bands back: nothing changed after all.
    if (active) await db.update(table).set({ status: 'active', revokedAt: null, revokedBy: null, revokedReason: null }).where(eq(table.id, active.id))
    for (const { row } of clashes) {
      await db.update(table).set({
        status: row.status,
        revokedAt: row.revokedAt,
        revokedBy: row.revokedBy,
        revokedReason: row.revokedReason,
        numberHash: row.numberHash,
        nfcUidHash: row.nfcUidHash,
      }).where(eq(table.id, row.id))
    }
    return await rethrowOperationWristbandConflict(error, input.operationId, { userId: input.userId, number: input.number, nfcUid: input.nfcUid })
  }
}

/** Removes every band of an operation (the operation is deleted) or of a user (the user is deleted). */
export async function deleteOperationWristbandsOf(owner: { operationId: string } | { userId: number }) {
  const table = schema.operationWristbands
  if ('operationId' in owner) await db.delete(table).where(eq(table.operationId, owner.operationId))
  else await db.delete(table).where(eq(table.userId, owner.userId))
}

// --- The person's own and one person's bands ----------------------------------------------------------------------------

/** One band of the caller with its operation: number in full, the UID's last 4 characters. `row` is opened. */
export function toMyOperationWristbandDto(
  row: OperationWristbandRow,
  operation: { id: string, slug: string, name: Translated, startsAt: Date, endsAt: Date | null, public: boolean },
): MyOperationWristbandDto {
  return {
    id: row.id,
    number: row.number,
    nfcUidLast4: operationWristbandNfcLast4(row.nfcUid),
    status: row.status as OperationWristbandStatus,
    operation: {
      id: operation.id,
      slug: operation.slug,
      name: operation.name,
      startsAt: isoDate(operation.startsAt),
      endsAt: isoDate(operation.endsAt),
      public: operation.public,
    },
  }
}

/** The operations of `rows`, by id (only the fields the DTOs need). */
async function operationsOf(rows: OperationWristbandRow[]) {
  const ids = [...new Set(rows.map(row => row.operationId))]
  const operations = await inChunks(ids, part => db.select({
    id: schema.operations.id,
    slug: schema.operations.slug,
    name: schema.operations.name,
    status: schema.operations.status,
    startsAt: schema.operations.startsAt,
    endsAt: schema.operations.endsAt,
    public: schema.operations.public,
  }).from(schema.operations).where(inArray(schema.operations.id, part)))
  return new Map(operations.map(operation => [operation.id, operation]))
}

/**
 * The caller's active bands, with their operation, for the operations that are not archived: soonest operation
 * first. Only the last 4 characters of the UID leave the server.
 */
export async function listMyOperationWristbands(userId: number): Promise<MyOperationWristbandDto[]> {
  const table = schema.operationWristbands
  const stored = await db.select().from(table).where(and(eq(table.userId, userId), eq(table.status, 'active')))
  const operations = await operationsOf(stored)
  const rows = await openOperationWristbandRows(stored.filter((row) => {
    const operation = operations.get(row.operationId)
    return operation && (operation.status as OperationStatus) !== 'archived'
  }))
  return rows
    .map(row => toMyOperationWristbandDto(row, operations.get(row.operationId)!))
    .sort((a, b) => Date.parse(a.operation.startsAt) - Date.parse(b.operation.startsAt))
}

// --- Self-registration --------------------------------------------------------------------------------------------------

/**
 * The operations a person may register their own band for: the ones they take part in
 * (`operations:participation:resolve`) that are current ({@link isCurrentOperation}), soonest first.
 */
export async function currentOperationsOfOperationWristbandUser(event: H3Event, userId: number) {
  const now = Date.now()
  return (await listParticipatingOperations(event, userId)).filter(operation => isCurrentOperation(operation, now))
}

/** The caller's current operations, each with the band they wear there (its last 4 characters only). */
export async function listOperationWristbandRegisterOptions(event: H3Event, userId: number): Promise<OperationWristbandRegisterOption[]> {
  const operations = await currentOperationsOfOperationWristbandUser(event, userId)
  if (!operations.length) return []
  const table = schema.operationWristbands
  const stored = await inChunks(operations.map(operation => operation.id), part => db.select().from(table)
    .where(and(eq(table.userId, userId), eq(table.status, 'active'), inArray(table.operationId, part))))
  const bands = new Map((await openOperationWristbandRows(stored)).map(row => [row.operationId, row]))
  return operations.map((operation) => {
    const band = bands.get(operation.id)
    return {
      operation: {
        id: operation.id,
        slug: operation.slug,
        name: operation.name as Translated,
        status: operation.status as OperationStatus,
        startsAt: isoDate(operation.startsAt),
        endsAt: isoDate(operation.endsAt),
      },
      myWristband: band ? { id: band.id, numberLast4: operationWristbandNumberLast4(band.number), nfcUidLast4: operationWristbandNfcLast4(band.nfcUid) } : null,
    }
  })
}

/**
 * The self-service answer to a failed self-registration: 409 `wristband_active_exists` tells the person to contact
 * staff, and a number or UID that is another band's is one 409 `wristband_taken` (it does not say which, so the route
 * cannot be used to probe numbers). Any other error is returned as it is.
 */
export function toSelfServiceOperationWristbandError(error: unknown): unknown {
  const code = (error as { data?: { code?: unknown } } | null)?.data?.code
  if (code === 'wristband_active_exists') {
    return apiError(409, 'wristband_active_exists', 'You already have a wristband for this operation. Contact staff to replace it.')
  }
  if (code === 'wristband_number_taken' || code === 'wristband_nfc_taken' || code === 'conflict') {
    return apiError(409, 'wristband_taken', 'This wristband is linked to someone else. Contact staff.')
  }
  return error
}

/** Every band of one user across operations, newest first, for staff. */
export async function listUserOperationWristbands(userId: number): Promise<UserOperationWristbandDto[]> {
  const table = schema.operationWristbands
  const rows = await db.select().from(table).where(eq(table.userId, userId)).orderBy(desc(table.createdAt), desc(table.id))
  const [dtos, operations] = await Promise.all([operationWristbandDtos(rows), operationsOf(rows)])
  return dtos.map((dto) => {
    const operation = operations.get(dto.operationId)
    return { ...dto, operation: operation ? { id: operation.id, slug: operation.slug, name: operation.name } : null }
  })
}
