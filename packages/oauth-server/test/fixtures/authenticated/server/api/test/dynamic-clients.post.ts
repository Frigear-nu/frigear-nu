import { eq } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { z } from 'zod'

// Test only: moves dynamic clients back in time (`createdAt`, `lastUsedAt`), then runs the cleanup the scheduled task runs.
const bodySchema = z.object({
  backdate: z.array(z.object({
    id: z.string(),
    createdAt: z.iso.datetime().optional(),
    lastUsedAt: z.iso.datetime().optional(),
  })).default([]),
})

export default defineEventHandler(async (event) => {
  const { backdate } = await readValidatedBody(event, bodySchema.parse)
  for (const { id, createdAt, lastUsedAt } of backdate) {
    await db.update(schema.oauthApplications).set({
      ...(createdAt ? { createdAt: new Date(createdAt) } : {}),
      ...(lastUsedAt ? { lastUsedAt: new Date(lastUsedAt) } : {}),
    }).where(eq(schema.oauthApplications.id, id))
  }
  const result = await clearOAuthDynamicClients()
  const remaining = await db.select({ id: schema.oauthApplications.id }).from(schema.oauthApplications)
  return { ...result, remaining: remaining.map(row => row.id) }
})
