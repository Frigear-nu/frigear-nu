import { db, schema } from '@nuxthub/db'
import { desc } from 'drizzle-orm'
import { eventsListFilter } from '../../../utils/admin'

export default defineScopedMcpTool({
  description: 'List all events including drafts and archived ones (staff).',
  permission: 'events:manage',
  annotations: { readOnlyHint: true },
  handler: async (_args, { event, principal }) =>
    db.select().from(schema.events).where(await eventsListFilter(event, principal)).orderBy(desc(schema.events.startsAt)),
})
