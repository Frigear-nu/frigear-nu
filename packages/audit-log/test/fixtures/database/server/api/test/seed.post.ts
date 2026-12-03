import { z } from 'zod'
import { db, schema } from '@nuxthub/db'
import { newId } from '@frigear-nu/module-kit/id'

// Test-only: writes an entry as of `createdAt` (an ISO date), which `recordAudit` never does, for the prune.
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, z.object({ action: z.string(), module: z.string(), createdAt: z.string() }).parse)
  const [row] = await db.insert(schema.auditLog).values({
    id: newId('aud'),
    action: body.action,
    kind: 'other',
    module: body.module,
    credential: 'system',
    createdAt: new Date(body.createdAt),
  }).returning()
  return { id: row!.id }
})
