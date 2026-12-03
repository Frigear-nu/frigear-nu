import { and, eq } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { H3Event } from 'h3'
import type { AuthPrincipal } from '@frigear-nu/auth/utils'
import { db, schema } from '@nuxthub/db'
import { conflict, isoDate, notFound } from '@frigear-nu/module-kit/server'
import type { FormsListFilterContext, FormAccessTokenDto, FormAdminDto, FormSummaryDto, PublicFormDto, SubmissionDto, SubmissionFileDto, SubmissionSummaryDto } from '../../../types'
import { newId } from '../../utils'
import { renderAnswers } from './render'
import { ensureFormsManaged, formsManagedByConfig, isFormManaged } from './managed'
import type { z } from 'zod'
import type { formInput, formPatch } from './admin-schemas'

type FormRow = typeof schema.forms.$inferSelect

export const toPublicForm = (row: FormRow): PublicFormDto => {
  const { delivery: _delivery, ...definition } = row.definition
  return { id: row.id, slug: row.slug, name: row.name, version: row.version, definition }
}

export const toFormTokenDto = (row: typeof schema.formAccessTokens.$inferSelect): FormAccessTokenDto => ({
  id: row.id,
  name: row.name,
  prefix: row.prefix,
  createdAt: isoDate(row.createdAt),
  lastUsedAt: isoDate(row.lastUsedAt),
  revokedAt: isoDate(row.revokedAt),
})

export const toAdminForm = (row: FormRow): FormAdminDto => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  status: row.status,
  version: row.version,
  definition: row.definition,
  type: row.type,
  managed: isFormManaged(row),
  createdAt: isoDate(row.createdAt),
  updatedAt: isoDate(row.updatedAt),
})

/** A row of the admin form list. */
export const toFormSummaryDto = (row: FormRow, submissionCount: number): FormSummaryDto => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  status: row.status,
  version: row.version,
  storage: row.definition.storage,
  mode: row.definition.mode,
  submissionCount,
  type: row.type,
  managed: isFormManaged(row),
  updatedAt: isoDate(row.updatedAt),
})

type SubmissionRow = typeof schema.formSubmissions.$inferSelect
type SubmissionFileRow = typeof schema.formSubmissionFiles.$inferSelect

/** A row of a form's submission list: the first few answers as a preview. */
export const toSubmissionSummaryDto = (row: SubmissionRow): SubmissionSummaryDto => ({
  id: row.id,
  createdAt: isoDate(row.createdAt),
  locale: row.locale,
  userId: row.userId,
  deliveryStatus: row.deliveryStatus,
  preview: renderAnswers(row.definitionSnapshot, row.answers, row.locale)
    .filter(answer => answer.value)
    .slice(0, 3)
    .map(({ label, value }) => ({ label, value: value.slice(0, 120) })),
})

/** File metadata of a submission; the blob pathname stays on the server. */
export const toSubmissionFileDto = (row: SubmissionFileRow): SubmissionFileDto => ({
  id: row.id,
  fieldKey: row.fieldKey,
  filename: row.filename,
  contentType: row.contentType,
  size: row.size,
})

export const toSubmissionDto = (row: SubmissionRow, files: SubmissionFileRow[]): SubmissionDto => ({
  id: row.id,
  formId: row.formId,
  formSlug: row.formSlug,
  formVersion: row.formVersion,
  definition: row.definitionSnapshot,
  answers: row.answers,
  files: files.map(toSubmissionFileDto),
  locale: row.locale,
  userId: row.userId,
  deliveryStatus: row.deliveryStatus,
  deliveryError: row.deliveryError,
  createdAt: isoDate(row.createdAt),
})

export async function findSubmissionById(id: string): Promise<SubmissionRow> {
  const [row] = await db.select().from(schema.formSubmissions).where(eq(schema.formSubmissions.id, id)).limit(1)
  if (!row) throw notFound('Submission not found.')
  return row
}

export async function findFormById(id: string): Promise<FormRow> {
  await ensureFormsManaged()
  const [row] = await db.select().from(schema.forms).where(eq(schema.forms.id, id)).limit(1)
  if (!row) throw notFound('Form not found.')
  return row
}

/** The permissions whose record-level policies run on one form. */
export type FormsRecordPermission = 'forms:manage' | 'forms:credentials'

/**
 * Loads the form `formId` (404 `not_found`) and authorizes `permission` on it. Every record-level check of
 * `forms:manage` and `forms:credentials` goes through here, so their policies always receive the stored FORM row
 * (`typeof schema.forms.$inferSelect`), never a submission, token or secret: a route acting on a child record passes
 * the form it belongs to. Call it after `authorize(event, permission)` without a record, so a caller who may not do the
 * action at all gets 401/403 before any 404. Returns the form row.
 */
export async function authorizeFormRecord(event: H3Event, formId: string, permission: FormsRecordPermission = 'forms:manage'): Promise<FormRow> {
  const row = await findFormById(formId)
  await authorize(event, permission, row)
  return row
}

/** Loads the submission `id` (404 `not_found`) and authorizes `permission` on its form. Returns the submission row. */
export async function authorizeSubmissionRecord(event: H3Event, id: string, permission: FormsRecordPermission = 'forms:manage'): Promise<SubmissionRow> {
  const row = await findSubmissionById(id)
  await authorizeFormRecord(event, row.formId, permission)
  return row
}

/**
 * The host's narrowing of the staff lists of forms (`forms:list:filter`), as one condition on `schema.forms`, or
 * `undefined` when no listener narrows. Every list that checks `forms:manage` without a record ANDs it into its query.
 */
export async function formsListFilter(event: H3Event, principal: AuthPrincipal): Promise<SQL | undefined> {
  const ctx: FormsListFilterContext = { event, principal, where: [] }
  await useNitroApp().hooks.callHook('forms:list:filter', ctx)
  return ctx.where.length ? and(...ctx.where) : undefined
}

export async function findFormBySlug(slug: string): Promise<FormRow | undefined> {
  await ensureFormsManaged()
  const [row] = await db.select().from(schema.forms).where(eq(schema.forms.slug, slug)).limit(1)
  return row
}

export async function findPublishedForm(slug: string): Promise<FormRow> {
  const row = await findFormBySlug(slug)
  // A template is never public, whatever its status: it is only previewed and duplicated in the admin.
  if (!row || row.status !== 'published' || row.type !== 'form') throw notFound('Form not found.')
  return row
}

export async function createForm(input: z.output<typeof formInput>): Promise<FormRow> {
  if (isFormManaged(input.slug)) throw formsManagedByConfig()
  if (await findFormBySlug(input.slug)) {
    throw conflict('A form with this slug already exists.', { field: 'slug' })
  }
  const [row] = await db.insert(schema.forms).values({ id: newId('frm'), ...input }).returning()
  return row!
}

export async function patchForm(id: string, input: z.output<typeof formPatch>): Promise<FormRow> {
  const current = await findFormById(id)
  // Slug, name, status and definition of a managed form come from nuxt.config; other slugs may not take its slug.
  if (isFormManaged(current) || (input.slug && isFormManaged(input.slug))) throw formsManagedByConfig()
  if (input.slug && input.slug !== current.slug && await findFormBySlug(input.slug)) {
    throw conflict('A form with this slug already exists.', { field: 'slug' })
  }
  // A changed definition is a new version; submissions keep the snapshot they were made against.
  const definitionChanged = input.definition !== undefined && JSON.stringify(input.definition) !== JSON.stringify(current.definition)
  const [row] = await db.update(schema.forms).set({
    ...input,
    version: definitionChanged ? current.version + 1 : current.version,
  }).where(eq(schema.forms.id, current.id)).returning()
  return row!
}
