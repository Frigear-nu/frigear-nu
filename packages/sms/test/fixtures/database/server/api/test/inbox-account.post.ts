import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { newId } from '@frigear-nu/module-kit/id'

// Test-only: an `sms` channel account of the `texts` mailbox at a receive number.
export default defineEventHandler(async (event) => {
  const { address } = await readBody<{ address: string }>(event)
  await inboxEnsureMailboxesSeeded(event)
  const [mailbox] = await db.select().from(schema.inboxMailboxes).where(eq(schema.inboxMailboxes.key, 'texts')).limit(1)
  const [row] = await db.insert(schema.inboxChannelAccounts).values({ id: newId('ica'), mailboxId: mailbox!.id, channel: 'sms', address, config: {}, enabled: true }).returning()
  return row
})
