import { db, schema } from '@nuxthub/db'
import { asc, eq } from 'drizzle-orm'

// Test-only: the inbox threads of the `sms` channel with their messages.
export default defineEventHandler(async () => {
  const threads = await db.select().from(schema.inboxThreads).where(eq(schema.inboxThreads.channel, 'sms')).orderBy(asc(schema.inboxThreads.createdAt))
  const messages = await db.select().from(schema.inboxMessages).orderBy(asc(schema.inboxMessages.createdAtMs))
  return threads.map(thread => ({ ...thread, messages: messages.filter(message => message.threadId === thread.id) }))
})
