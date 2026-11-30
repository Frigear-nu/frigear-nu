import { db, schema } from '@nuxthub/db'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { apiError, badRequest, inChunks, isUniqueViolation, isoDate, newId, notFound } from '@frigear-nu/module-kit/server'
import {
  OPERATION_WRISTBAND_NOTE_MAX_LENGTH,
  OPERATION_WRISTBAND_NUMBER_MAX_LENGTH,
  isOperationWristbandNfcUid,
  normalizeOperationWristbandNfcUid,
  normalizeOperationWristbandNumber,
  operationWristbandNfcLast4,
} from '../../utils/wristbands'
import type {
  MyOperationWristbandDto,
  OperationStatus,
  OperationWristbandDto,
  OperationWristbandSource,
  OperationWristbandStatus,
  UserOperationWristbandDto,
} from '../../../types'

// The wristbands of `@frigear-nu/operations` (only with `@frigear-nu/users`): lookups, the DTOs and the writes the
// routes share. Auto-imported into Nitro, so every export is prefixed `operationWristband` / `OperationWristband`.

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

export const operationWristbandParams = z.object({
  id: z.string().trim().min(1),
  wristbandId: z.string().trim().min(1),
})

// --- DTOs ---------------------------------------------------------------------------------------------------------------

/** The staff view of a band, with the person (`null` when the user is gone). */
export function toOperationWristbandDto(row: OperationWristbandRow, person: PersonRef | null | undefined): OperationWristbandDto {
  return {
    id: row.id,
    operationId: row.operationId,
    userId: row.userId,
    user: person ? { id: person.id, name: person.name, nickname: person.nickname, email: person.email, avatar: person.avatar } : null,
    number: row.number,
    nfcUid: row.nfcUid ?? null,
    status: row.status as OperationWristbandStatus,
    note: row.note ?? null,
    source: row.source as OperationWristbandSource,
    createdAt: isoDate(row.createdAt),
    createdBy: row.createdBy ?? null,
    revokedAt: isoDate(row.revokedAt),
    updatedAt: isoDate(row.updatedAt),
  }
}

/** The staff DTOs of `rows`, with their people loaded in one go. */
export async function operationWristbandDtos(rows: OperationWristbandRow[]): Promise<OperationWristbandDto[]> {
  const people = await loadUserRefs(rows.map(row => row.userId))
  return rows.map(row => toOperationWristbandDto(row, people.get(row.userId)))
}

/** The staff DTO of one band. */
export async function operationWristbandDto(row: OperationWristbandRow): Promise<OperationWristbandDto> {
  const [dto] = await operationWristbandDtos([row])
  return dto!
}

// --- Lookups ------------------------------------------------------------------------------------------------------------

/**
 * The band of an operation with this printed number or NFC UID (any status), for whoever checks bands at a gate. The
 * value is normalised like stored values (the number trimmed, the UID without separators and uppercased); an empty or
 * malformed UID finds nothing. Callers check the band's `status` and their own permissions.
 */
export async function findOperationWristband(operationId: string, by: { number: string } | { nfcUid: string }): Promise<OperationWristbandRow | undefined> {
  const table = schema.operationWristbands
  if ('number' in by) {
    const number = normalizeOperationWristbandNumber(by.number)
    if (!number) return undefined
    const [row] = await db.select().from(table).where(and(eq(table.operationId, operationId), eq(table.number, number))).limit(1)
    return row
  }
  const nfcUid = normalizeOperationWristbandNfcUid(by.nfcUid)
  if (!isOperationWristbandNfcUid(nfcUid)) return undefined
  const [row] = await db.select().from(table).where(and(eq(table.operationId, operationId), eq(table.nfcUid, nfcUid))).limit(1)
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
  source?: OperationWristbandSource
  createdBy?: number | null
}

/**
 * Gives a person a band at an operation. When they wear one already, `replace` marks that one `lost` (with
 * `revokedAt`) first; without it the answer is 409 `wristband_active_exists`. 400 `user_not_found` for an unknown user,
 * 409 `wristband_number_taken` / `wristband_nfc_taken` when the number or UID is another band's.
 */
export async function createOperationWristband(input: OperationWristbandCreateInput): Promise<OperationWristbandRow> {
  const table = schema.operationWristbands
  const people = await loadUserRefs([input.userId])
  if (!people.has(input.userId)) throw badRequest('There is no user with this id.', { field: 'userId', reason: 'user_not_found' })
  const active = await activeOperationWristbandOf(input.operationId, input.userId)
  if (active && !input.replace) throw operationWristbandActiveExists(active.id)
  await assertOperationWristbandFree(input.operationId, { number: input.number, nfcUid: input.nfcUid })

  const now = new Date()
  if (active) await db.update(table).set({ status: 'lost', revokedAt: now }).where(eq(table.id, active.id))
  try {
    const [row] = await db.insert(table).values({
      id: newId('owb'),
      operationId: input.operationId,
      userId: input.userId,
      number: input.number,
      nfcUid: input.nfcUid ?? null,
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
    // Put the replaced band back: nothing changed after all.
    if (active) await db.update(table).set({ status: 'active', revokedAt: null }).where(eq(table.id, active.id))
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
  const rows = await db.select().from(table).where(and(eq(table.userId, userId), eq(table.status, 'active')))
  const operations = await operationsOf(rows)
  return rows.flatMap((row) => {
    const operation = operations.get(row.operationId)
    if (!operation || (operation.status as OperationStatus) === 'archived') return []
    return [{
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
    }]
  }).sort((a, b) => Date.parse(a.operation.startsAt) - Date.parse(b.operation.startsAt))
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
