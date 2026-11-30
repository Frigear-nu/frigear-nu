import { and, asc, count, desc, eq, isNotNull, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { likeContains, pageQuery, pageRange, paginate } from '@frigear-nu/module-kit/server'
import { smsAccess } from '../../../access'
import type { SmsMessagesPageDto } from '../../../../types'
import { messagesQuerySchema } from '../../schemas'

const querySchema = pageQuery({ sort: ['createdAt'], filters: messagesQuerySchema })

// The message log: sent (`direction=out`, the outbox, filtered by `source`: the sending module) or received
// (`direction=in`), newest first. `sources` lists the modules that sent something, for the filter.
export default defineEventHandler(async (event): Promise<SmsMessagesPageDto> => {
  await authorize(event, smsAccess.permissions['system-admin:read'])
  const query = await getValidatedQuery(event, querySchema.parse)
  const { db, schema } = useSmsDb()
  const { limit, offset } = pageRange(query)
  const sources = (await db.selectDistinct({ source: schema.smsOutbox.source }).from(schema.smsOutbox).where(isNotNull(schema.smsOutbox.source)).orderBy(asc(schema.smsOutbox.source)))
    .map(row => row.source!)
  if (query.direction === 'in') {
    const table = schema.smsInbound
    const where = query.q ? or(likeContains(table.from, query.q), likeContains(table.to, query.q), likeContains(table.body, query.q)) : undefined
    const [rows, [total]] = await Promise.all([
      db.select().from(table).where(where).orderBy(desc(table.receivedAt)).limit(limit).offset(offset),
      db.select({ total: count() }).from(table).where(where),
    ])
    return { ...paginate({ items: rows.map(toSmsInboundDto), total: Number(total?.total ?? 0), query }), sources }
  }
  const table = schema.smsOutbox
  const conditions: SQL[] = []
  if (query.status) conditions.push(eq(table.status, query.status))
  if (query.broadcastId) conditions.push(eq(table.broadcastId, query.broadcastId))
  if (query.source) conditions.push(eq(table.source, query.source))
  if (query.q) conditions.push(or(likeContains(table.to, query.q), likeContains(table.body, query.q))!)
  const where = conditions.length ? and(...conditions) : undefined
  const [rows, [total]] = await Promise.all([
    db.select().from(table).where(where).orderBy(desc(table.createdAt)).limit(limit).offset(offset),
    db.select({ total: count() }).from(table).where(where),
  ])
  return { ...paginate({ items: rows.map(toSmsOutboxDto), total: Number(total?.total ?? 0), query }), sources }
})
