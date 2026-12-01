import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { eq, inArray } from 'drizzle-orm'
import { blob } from '@nuxthub/blob'
import type { Grant } from '@frigear-nu/auth/grants'
import { apiError, badRequest, chunkParams, isoDate, notFound, validationError } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import { documentsAccess } from '../../access'
import { documentChain, documentSubtree, effectiveDocumentGrants, isDocumentChainPublic, isDocumentChainVisible } from '../../utils/tree'
import type { DocumentGrantsReader } from '../../utils/tree'
import { DOCUMENTS_MAX_FILE_BYTES, documentContentDisposition, documentTitleFromFilename, safeDocumentFilename, sniffDocumentType } from '../../utils/file'
import type { AdminDocumentDto, DocumentDto, DocumentKind, Translated } from '../../../types'
import type { DocumentsFileMetaInput, DocumentsFolderInput, DocumentsPatchInput } from './documents-schemas'

export type DocumentRow = typeof schema.documents.$inferSelect

// --- Reading ---------------------------------------------------------------------------------

/**
 * Every folder and file. The whole table is read once per request: the visibility walk needs the folders above each
 * document, and an organisation's documents are a bounded list (hundreds, not millions).
 */
export async function listDocumentRows(): Promise<DocumentRow[]> {
  return db.select().from(schema.documents)
}

/** The rows by id, for `documentChain`. */
export const documentsById = (rows: DocumentRow[]) => new Map(rows.map(row => [row.id, row]))

/** Who reads in this request: managers see everything; anyone else through `grantsCanRead` on the list that applies. */
export interface DocumentsReader {
  manager: boolean
  canRead: DocumentGrantsReader
}

/**
 * The reader of a request. Each grant list is checked once (`grantsCanRead` of `documents:read` on `{ grants }`): a
 * `public` grant needs no sign-in, anything else goes through the policy. Holders of `documents:manage` see everything,
 * also documents whose list is empty.
 */
export async function documentsReader(event: H3Event): Promise<DocumentsReader> {
  const manager = await allows(event, documentsAccess.permissions.manage)
  const seen = new Map<string, Promise<boolean>>()
  const canRead: DocumentGrantsReader = (grants) => {
    if (manager) return Promise.resolve(true)
    const key = JSON.stringify(grants ?? [])
    if (!seen.has(key)) seen.set(key, grantsCanRead(event, documentsAccess.permissions.read, { grants }))
    return seen.get(key)!
  }
  return { manager, canRead }
}

/** Whether the reader sees `row`: it and every folder above it admit them, and none of those folders is missing. */
export function isDocumentVisible(row: DocumentRow, byId: ReadonlyMap<string, DocumentRow>, reader: DocumentsReader): Promise<boolean> {
  return isDocumentChainVisible(documentChain(row, byId), reader.canRead)
}

/** Whether anonymous visitors see `row` (every list on the way holds `public`): its download may be cached publicly. */
export function isDocumentPublic(row: DocumentRow, byId: ReadonlyMap<string, DocumentRow>): boolean {
  return isDocumentChainPublic(documentChain(row, byId))
}

// --- DTOs ------------------------------------------------------------------------------------

export function toDocumentDto(row: DocumentRow): DocumentDto {
  const file = row.kind === 'file'
  return {
    id: row.id,
    parentId: row.parentId,
    kind: row.kind as DocumentKind,
    title: row.title as Translated,
    description: (row.description as Translated | null) ?? null,
    icon: row.icon,
    sortOrder: row.sortOrder,
    filename: file ? row.filename : null,
    contentType: file ? row.contentType : null,
    size: file ? row.size : null,
    createdAt: isoDate(row.createdAt),
    updatedAt: isoDate(row.updatedAt),
  }
}

export function toAdminDocumentDto(row: DocumentRow, byId: ReadonlyMap<string, DocumentRow>): AdminDocumentDto {
  const chain = documentChain(row, byId)
  return {
    ...toDocumentDto(row),
    grants: (row.grants as Grant[] | null) ?? null,
    effectiveGrants: effectiveDocumentGrants(chain ?? [row]) as Grant[],
    public: isDocumentChainPublic(chain),
    createdBy: row.createdBy,
  }
}

/** The staff DTO of one document, read again with the rest (its effective grants depend on its folders). */
export async function loadAdminDocumentDto(id: string): Promise<AdminDocumentDto> {
  const byId = documentsById(await listDocumentRows())
  const row = byId.get(id)
  if (!row) throw notFound('The document does not exist.')
  return toAdminDocumentDto(row, byId)
}

// --- Writing ---------------------------------------------------------------------------------

export async function getDocumentRowOr404(id: string): Promise<DocumentRow> {
  const [row] = await db.select().from(schema.documents).where(eq(schema.documents.id, id)).limit(1)
  if (!row) throw notFound('The document does not exist.')
  return row
}

/** Checks that `parentId` is a folder (400 otherwise) and, when moving `movingId`, not that document or one below it. */
async function assertDocumentsParent(parentId: string | null | undefined, movingId?: string): Promise<void> {
  if (!parentId) return
  const rows = await listDocumentRows()
  const parent = rows.find(row => row.id === parentId)
  if (!parent || parent.kind !== 'folder') throw validationError([{ path: ['parentId'], message: 'Pick a folder that exists.' }], 'Invalid folder')
  if (movingId && documentSubtree(rows, movingId).includes(parentId)) {
    throw validationError([{ path: ['parentId'], message: 'A folder cannot go inside itself.' }], 'Invalid folder')
  }
}

/**
 * The grant list to store: `null` (the same as the folder) or a checked list. Left out, a new document in a folder
 * inherits and one at the top level gets the empty list (managers only).
 */
async function documentsGrantsToStore(event: H3Event, grants: Grant[] | null | undefined, parentId: string | null, stored?: unknown): Promise<Grant[] | null> {
  if (grants === undefined) return parentId ? null : []
  if (grants === null) return null
  return grantsValidate(event, grants, { stored })
}

const nextSortOrder = async (parentId: string | null) => {
  const rows = await listDocumentRows()
  return rows.filter(row => row.parentId === parentId).reduce((max, row) => Math.max(max, row.sortOrder + 1), 0)
}

const userIdOf = (principal: { user?: { id: string | number } | null }) => principal.user ? String(principal.user.id) : null

export async function createDocumentFolderRow(event: H3Event, input: DocumentsFolderInput, principal: { user?: { id: string | number } | null }): Promise<DocumentRow> {
  const parentId = input.parentId ?? null
  await assertDocumentsParent(parentId)
  const grants = await documentsGrantsToStore(event, input.grants as Grant[] | null | undefined, parentId)
  const [row] = await db.insert(schema.documents).values({
    id: newId('doc'),
    parentId,
    kind: 'folder',
    title: input.title,
    description: input.description ?? null,
    icon: input.icon ?? null,
    sortOrder: input.sortOrder ?? await nextSortOrder(parentId),
    grants,
    createdBy: userIdOf(principal),
  }).returning()
  return row!
}

/** A stored upload, before or after it gets a row. */
export type StoredDocumentFile = { pathname: string, filename: string, contentType: string, size: number }

/** Inserts the row of an upload already in Blob; the stored file is deleted again when the insert fails. */
export async function createDocumentFileRow(event: H3Event, id: string, meta: DocumentsFileMetaInput, file: StoredDocumentFile, title: Translated, principal: { user?: { id: string | number } | null }): Promise<DocumentRow> {
  try {
    const parentId = meta.parentId ?? null
    const grants = await documentsGrantsToStore(event, meta.grants as Grant[] | null | undefined, parentId)
    const [row] = await db.insert(schema.documents).values({
      id,
      parentId,
      kind: 'file',
      title,
      description: meta.description ?? null,
      icon: meta.icon ?? null,
      sortOrder: meta.sortOrder ?? await nextSortOrder(parentId),
      grants,
      pathname: file.pathname,
      filename: file.filename,
      contentType: file.contentType,
      size: file.size,
      createdBy: userIdOf(principal),
    }).returning()
    return row!
  }
  catch (error) {
    await deleteDocumentBlobs([file.pathname])
    throw error
  }
}

/** Checks the folder of a new upload before its bytes are stored. */
export const assertDocumentsUploadParent = (parentId: string | null | undefined) => assertDocumentsParent(parentId)

export async function patchDocumentRow(event: H3Event, existing: DocumentRow, patch: DocumentsPatchInput): Promise<DocumentRow> {
  const parentId = patch.parentId === undefined ? existing.parentId : patch.parentId ?? null
  if (patch.parentId !== undefined && parentId !== existing.parentId) await assertDocumentsParent(parentId, existing.id)
  const grants = patch.grants === undefined
    ? undefined
    : await documentsGrantsToStore(event, patch.grants as Grant[] | null, parentId, existing.grants)
  const [row] = await db.update(schema.documents).set({
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.description !== undefined ? { description: patch.description ?? null } : {}),
    ...(patch.icon !== undefined ? { icon: patch.icon ?? null } : {}),
    ...(patch.parentId !== undefined ? { parentId } : {}),
    ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
    ...(grants !== undefined ? { grants } : {}),
    updatedAt: new Date(),
  }).where(eq(schema.documents.id, existing.id)).returning()
  return row!
}

/** Points a file document at a new upload and deletes the old one from Blob. */
export async function replaceDocumentFileRow(existing: DocumentRow, file: StoredDocumentFile): Promise<DocumentRow> {
  let row: DocumentRow | undefined
  try {
    [row] = await db.update(schema.documents).set({
      pathname: file.pathname,
      filename: file.filename,
      contentType: file.contentType,
      size: file.size,
      updatedAt: new Date(),
    }).where(eq(schema.documents.id, existing.id)).returning()
  }
  catch (error) {
    await deleteDocumentBlobs([file.pathname])
    throw error
  }
  if (existing.pathname && existing.pathname !== file.pathname) await deleteDocumentBlobs([existing.pathname])
  return row!
}

/** Deletes a document, and for a folder everything below it, with their stored files. Answers how many rows went. */
export async function deleteDocumentRows(existing: DocumentRow): Promise<number> {
  const rows = await listDocumentRows()
  const ids = documentSubtree(rows, existing.id)
  const idSet = new Set(ids)
  const pathnames = rows.filter(row => idSet.has(row.id) && row.pathname).map(row => row.pathname!)
  // Deepest first, so a database that enforces the parent key without cascading never refuses a row.
  for (const chunk of chunkParams([...ids].reverse())) await db.delete(schema.documents).where(inArray(schema.documents.id, chunk))
  await deleteDocumentBlobs(pathnames)
  return ids.length
}

// --- Blob ------------------------------------------------------------------------------------

/** Deletes stored files; a failure is logged, never thrown (the rows already moved on). */
export async function deleteDocumentBlobs(pathnames: string[]): Promise<void> {
  if (!pathnames.length) return
  await blob.del(pathnames).catch((error: unknown) => console.error('[documents] stored files could not be deleted', error))
}

/** Room for the multipart boundary, the part headers and the `meta` part around the file. */
const MULTIPART_ALLOWANCE = 64 * 1024

/** The largest upload in bytes (`settings.maxFileBytes`, 25 MB by default). */
export function documentsMaxFileBytes(event: H3Event): number {
  return Number(useRuntimeConfig(event).public.documents?.maxFileBytes) || DOCUMENTS_MAX_FILE_BYTES
}

/**
 * Reads a multipart request: the `file` part, typed by its name and bytes (415 `unsupported_media_type` otherwise), at
 * most `settings.maxFileBytes` (413 `file_too_large`, checked on `content-length` before the body is read), and the
 * `meta` part as JSON when there is one. Authorize the caller before calling it.
 */
export async function readDocumentUpload(event: H3Event): Promise<{ data: Buffer, filename: string, contentType: string, meta: unknown }> {
  if (!(getRequestHeader(event, 'content-type') ?? '').includes('multipart/form-data')) throw badRequest('Send the file as multipart/form-data.')
  const maxBytes = documentsMaxFileBytes(event)
  const tooLarge = () => apiError(413, 'file_too_large', `The file is larger than ${Math.round(maxBytes / 1024 / 1024 * 10) / 10} MB.`, { maxBytes })
  // The body is read into memory: refuse a request that does not say how large it is, or says it is too large, first.
  const length = Number(getRequestHeader(event, 'content-length'))
  if (!Number.isFinite(length) || length <= 0 || length > maxBytes + MULTIPART_ALLOWANCE) throw tooLarge()
  const parts = await readMultipartFormData(event) ?? []
  const file = parts.find(part => part.name === 'file' && part.filename)
  if (!file) throw validationError([{ path: ['file'], message: 'Choose a file.' }], 'Missing file')
  if (file.data.byteLength > maxBytes) throw tooLarge()
  const filename = safeDocumentFilename(file.filename!)
  const contentType = sniffDocumentType(filename, new Uint8Array(file.data.buffer, file.data.byteOffset, file.data.byteLength))
  if (!contentType) throw apiError(415, 'unsupported_media_type', 'This kind of file is not accepted. Upload a PDF, an image, an office document or a text file.')
  const metaPart = parts.find(part => part.name === 'meta')
  let meta: unknown = {}
  if (metaPart) {
    try {
      meta = JSON.parse(metaPart.data.toString('utf8'))
    }
    catch {
      throw validationError([{ path: ['meta'], message: 'The fields are not valid JSON.' }], 'Invalid fields')
    }
  }
  return { data: file.data, filename, contentType, meta }
}

/** Stores an upload under `documents/<id>/` with a random suffix, so every version has a path of its own. */
export async function putDocumentBlob(id: string, upload: { data: Buffer, filename: string, contentType: string }): Promise<StoredDocumentFile> {
  const saved = await blob.put(upload.filename, upload.data, { contentType: upload.contentType, prefix: `documents/${id}`, addRandomSuffix: true })
  return { pathname: saved.pathname, filename: upload.filename, contentType: upload.contentType, size: upload.data.byteLength }
}

/**
 * Sends a stored file as an attachment: its stored type, `nosniff`, and `cache-control` `public` only when anonymous
 * visitors may see it (`isDocumentPublic`), else `private, no-store`. 404 when the file is gone from Blob.
 */
export async function serveDocumentFile(event: H3Event, row: DocumentRow, options: { public: boolean }) {
  if (!row.pathname) throw notFound('The document does not exist.')
  const stored = await blob.get(row.pathname)
  if (!stored) throw notFound('The document does not exist.')
  setResponseHeader(event, 'content-type', row.contentType ?? 'application/octet-stream')
  setResponseHeader(event, 'content-disposition', documentContentDisposition(row.filename ?? 'file'))
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  setResponseHeader(event, 'cache-control', options.public ? 'public, max-age=300' : 'private, no-store')
  return stored
}

/** The title of an upload: the given one, else its file name without the extension. */
export const documentUploadTitle = (meta: DocumentsFileMetaInput, filename: string): Translated => meta.title ?? documentTitleFromFilename(filename)
