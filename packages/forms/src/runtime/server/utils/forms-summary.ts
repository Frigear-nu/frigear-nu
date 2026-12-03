import type { H3Event } from 'h3'
import { and, count, desc, eq, gte, lt } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { FormsAdminSummaryDto } from '../../../types'
import { FORMS_SUMMARY_DAYS, formsFailedLink } from '../../utils/summary'

const DAY_MS = 24 * 60 * 60 * 1000

type FormCount = { formId: string, name: string, value: number | string }

/**
 * New and failed submissions over the forms the caller manages (`formsListFilter`), for the admin dashboard. For a
 * caller who passed `authorize(event, 'forms:manage')`; once per request.
 */
export function formsAdminSummary(event: H3Event): Promise<FormsAdminSummaryDto> {
  const context = event.context as { formsAdminSummary?: Promise<FormsAdminSummaryDto> }
  return context.formsAdminSummary ??= countFormsSubmissions(event)
}

async function countFormsSubmissions(event: H3Event): Promise<FormsAdminSummaryDto> {
  const principal = await authorize(event, 'forms:manage')
  const visible = await formsListFilter(event, principal)
  const now = Date.now()
  const since = new Date(now - FORMS_SUMMARY_DAYS * DAY_MS)
  const before = new Date(now - 2 * FORMS_SUMMARY_DAYS * DAY_MS)
  const submissions = schema.formSubmissions
  const joined = () => db.select({ formId: submissions.formId, name: schema.forms.name, value: count() })
    .from(submissions)
    .innerJoin(schema.forms, eq(schema.forms.id, submissions.formId))

  const [recent, [previous], failed] = await Promise.all([
    joined().where(and(visible, gte(submissions.createdAt, since)))
      .groupBy(submissions.formId, schema.forms.name)
      .orderBy(desc(count()), schema.forms.name),
    db.select({ value: count() }).from(submissions)
      .innerJoin(schema.forms, eq(schema.forms.id, submissions.formId))
      .where(and(visible, gte(submissions.createdAt, before), lt(submissions.createdAt, since))),
    joined().where(and(visible, eq(submissions.deliveryStatus, 'failed')))
      .groupBy(submissions.formId, schema.forms.name)
      .orderBy(desc(count())),
  ]) as [FormCount[], { value: number | string }[], FormCount[]]
  return {
    days: FORMS_SUMMARY_DAYS,
    submissions: recent.reduce((sum, row) => sum + Number(row.value), 0),
    previous: Number(previous?.value ?? 0),
    forms: recent.slice(0, 3).map(row => ({ id: row.formId, name: row.name, count: Number(row.value) })),
    failed: failed.reduce((sum, row) => sum + Number(row.value), 0),
    failedForms: failed.map(row => ({ id: row.formId, count: Number(row.value) })),
  }
}

/** The link of the failed deliveries: the one form's failed submissions, or the forms list. */
export function formsFailedTo(summary: FormsAdminSummaryDto): string | undefined {
  const pages = (useRuntimeConfig().public as { forms?: { pages?: { admin?: string, adminSubmissions?: string } } }).forms?.pages
  return formsFailedLink(summary, pages)
}
