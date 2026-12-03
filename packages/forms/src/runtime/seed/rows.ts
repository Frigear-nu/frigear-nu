import { and, not, sql } from 'drizzle-orm'
import type { Column, Table } from 'drizzle-orm'
import type { SeedTableMatch } from '@frigear-nu/module-kit/seed'
import type { DeliveryStatus, FormDefinition, FormStatus } from '../../types'
import { parseFormDefinition } from '../utils'

/** Seeded form slugs start with this, so they are recognisable in the admin list and never take a real slug. */
export const SEED_FORM_SLUG_PREFIX = 'demo-'

export interface SeedFormInput {
  /** `ctx.id('frm')`. */
  id: string
  /** Must start with `demo-`. */
  slug: string
  name: string
  /** Default `published`. */
  status?: FormStatus
  /** Parsed with `parseFormDefinition`, so an invalid definition fails the plan. */
  definition: unknown
  createdAt?: Date
}

/** The values of a `forms` row (`ctx.row(schema.forms, seedFormRow(...))`), version 1. */
export function seedFormRow(input: SeedFormInput) {
  if (!input.slug.startsWith(SEED_FORM_SLUG_PREFIX)) {
    throw new Error(`[forms] seed form slug "${input.slug}" must start with "${SEED_FORM_SLUG_PREFIX}".`)
  }
  return {
    id: input.id,
    slug: input.slug,
    name: input.name,
    status: input.status ?? 'published' as FormStatus,
    definition: parseFormDefinition(input.definition),
    version: 1,
    ...(input.createdAt ? { createdAt: input.createdAt, updatedAt: input.createdAt } : {}),
  }
}

export interface SeedSubmissionInput {
  /** `ctx.id('fsb')`. */
  id: string
  /** The form row as planned (or as `seedFormRow` returned it). */
  form: { id: string, slug: string, version?: number, definition: FormDefinition }
  /** Answers from `forms.answers()`. */
  answers: Record<string, unknown>
  /** The signed-in submitter, if any. */
  userId?: number | null
  /** Default `en`. */
  locale?: string
  createdAt?: Date
}

/**
 * The values of a `form_submissions` row, in the shape the submit path stores after a successful delivery: the
 * definition snapshot and version of the form, the submitter, the locale and `deliveryStatus: 'delivered'`.
 */
export function seedSubmissionRow(input: SeedSubmissionInput) {
  return {
    id: input.id,
    formId: input.form.id,
    formSlug: input.form.slug,
    formVersion: input.form.version ?? 1,
    definitionSnapshot: input.form.definition,
    answers: input.answers,
    userId: input.userId ?? null,
    locale: input.locale ?? 'en',
    deliveryStatus: 'delivered' as DeliveryStatus,
    deliveryError: null,
    ...(input.createdAt ? { createdAt: input.createdAt } : {}),
  }
}

type FormsTables = {
  formSubmissions: Table & { id: Column, formId: Column }
  formSubmissionFiles: Table & { submissionId: Column }
  formAccessTokens: Table & { formId: Column }
  formAccess: Table & { formId: Column }
  formSecrets: Table & { formId: Column }
}

const match = <T extends Table>(table: T, where: SeedTableMatch<T>['where']): SeedTableMatch => ({ table, where }) as unknown as SeedTableMatch

/**
 * Rows the app made on seeded forms (real submissions and their files, access tokens, a password, secrets), in the
 * order they must go before the forms themselves: there are foreign keys to `forms`. A seed that writes forms puts
 * these in its `cleanup.also`, so removing its demo data never fails on them. Pass the merged `schema` of
 * `@nuxthub/db`.
 */
export function seedFormsCleanup(schema: FormsTables): SeedTableMatch[] {
  const { formSubmissions, formSubmissionFiles, formAccessTokens, formAccess, formSecrets } = schema
  return [
    match(formSubmissionFiles, (t, seed) =>
      sql`${t.submissionId} in (select ${formSubmissions.id} from ${formSubmissions} where ${seed.marked(formSubmissions.formId)})`),
    match(formSubmissions, (t, seed) => and(seed.marked(t.formId), not(seed.marked(t.id)))!),
    match(formAccessTokens, (t, seed) => seed.marked(t.formId)),
    match(formAccess, (t, seed) => seed.marked(t.formId)),
    match(formSecrets, (t, seed) => seed.marked(t.formId)),
  ]
}
