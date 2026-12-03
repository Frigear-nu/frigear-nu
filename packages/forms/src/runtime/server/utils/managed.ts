import { eq, inArray } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { apiError } from '@frigear-nu/module-kit/server'
import type { SeedForm } from '../../../types'
import { newId } from '../../utils'

type FormRow = typeof schema.forms.$inferSelect

let managedSlugs: Set<string> | undefined
let syncing: Promise<void> | undefined

/** The forms of `forms.managed` in nuxt.config (status already defaulted to `published` at build time). */
export function formsManagedConfig(): SeedForm[] {
  return useRuntimeConfig().forms.managed ?? []
}

/** Whether the form (or slug) is managed in nuxt.config: read-only in the admin, duplicate it to edit. */
export function isFormManaged(form: Pick<FormRow, 'slug'> | string): boolean {
  managedSlugs ??= new Set(formsManagedConfig().map(form => form.slug))
  return managedSlugs.has(typeof form === 'string' ? form : form.slug)
}

/** `409 managed_by_config`: the answer to every change of a managed form's slug, name, status or definition. */
export const formsManagedByConfig = () =>
  apiError(409, 'managed_by_config', 'This form is managed in nuxt.config (forms.managed). Duplicate it to make an editable copy.')

/**
 * Brings the database rows of the managed forms in line with nuxt.config, once per server instance: inserts the
 * missing ones and updates name, status and definition where they differ (a changed definition is a new version, as
 * in the admin). Every lookup of forms awaits it, so a cold instance never serves a stale row. A failure is retried
 * on the next call.
 */
export function ensureFormsManaged(): Promise<void> {
  syncing ??= syncManagedForms().catch((error) => {
    syncing = undefined
    throw error
  })
  return syncing
}

async function syncManagedForms(): Promise<void> {
  const forms = formsManagedConfig()
  if (!forms.length) return
  const existing = await db.select().from(schema.forms).where(inArray(schema.forms.slug, forms.map(form => form.slug)))
  const bySlug = new Map(existing.map(row => [row.slug, row]))
  for (const form of forms) {
    const status = form.status ?? 'published'
    const current = bySlug.get(form.slug)
    if (!current) {
      // Another instance may insert the same slug at the same time; the unique slug keeps one row.
      await db.insert(schema.forms).values({ id: newId('frm'), slug: form.slug, name: form.name, status, definition: form.definition })
        .onConflictDoNothing()
      continue
    }
    const definitionChanged = JSON.stringify(form.definition) !== JSON.stringify(current.definition)
    if (!definitionChanged && current.name === form.name && current.status === status) continue
    await db.update(schema.forms).set({
      name: form.name,
      status,
      definition: form.definition,
      version: definitionChanged ? current.version + 1 : current.version,
    }).where(eq(schema.forms.id, current.id))
  }
}
