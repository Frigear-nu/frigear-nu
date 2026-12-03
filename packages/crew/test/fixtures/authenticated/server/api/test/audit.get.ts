import { db, schema } from '@nuxthub/db'
import { asc } from 'drizzle-orm'

// Test-only: every audit log entry, oldest first.
export default defineEventHandler(() => db.select().from(schema.auditLog).orderBy(asc(schema.auditLog.createdAt), asc(schema.auditLog.id)))
