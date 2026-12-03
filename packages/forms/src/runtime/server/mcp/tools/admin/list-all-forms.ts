import { count, desc } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'

export default defineScopedMcpTool({
  description: 'List all forms including drafts, with submission counts (staff).',
  permission: 'forms:manage',
  annotations: { readOnlyHint: true },
  handler: async (_args, { event, principal }) => {
    await ensureFormsManaged()
    const rows = await db.select().from(schema.forms).where(await formsListFilter(event, principal)).orderBy(desc(schema.forms.updatedAt))
    const counts = await db.select({ formId: schema.formSubmissions.formId, total: count() })
      .from(schema.formSubmissions).groupBy(schema.formSubmissions.formId)
    const totals = new Map(counts.map(row => [row.formId, row.total]))
    return rows.map(row => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      type: row.type,
      status: row.status,
      version: row.version,
      submissionCount: totals.get(row.id) ?? 0,
    }))
  },
})
