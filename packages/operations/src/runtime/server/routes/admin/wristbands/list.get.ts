import { db, schema } from '@nuxthub/db'
import { and, count, eq, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { z } from 'zod'
import { idParams, likeContains, orderByQuery, pageQuery, pageRange, paginate, searchContains } from '@frigear-nu/module-kit/server'
import type { Page } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../../access'
import { OPERATION_WRISTBAND_SOURCES, OPERATION_WRISTBAND_STATUSES, isOperationWristbandNfcUid, normalizeOperationWristbandNfcUid, normalizeOperationWristbandNumber } from '../../../../utils/wristbands'
import type { OperationWristbandDto } from '../../../../../types'

const querySchema = pageQuery({
  // Not `number`: it is stored encrypted, so the database cannot order by it.
  sort: ['createdAt', 'status'],
  defaultSort: 'createdAt',
  filters: {
    // Not `status`: the operation page shares its URL query between the tabs (crew filters by `status`).
    wristbandStatus: z.enum(OPERATION_WRISTBAND_STATUSES).optional(),
    wristbandSource: z.enum(OPERATION_WRISTBAND_SOURCES).optional(),
    // One person's bands: the pairing station checks whether the person wears one already.
    userId: z.coerce.number().int().positive().optional(),
  },
})

// The wristbands of an operation, newest first by default. `q` searches the person's name (and nickname) and email
// (parts of them), and finds a band by its whole printed number or NFC UID (with or without separators): both are
// stored encrypted, so they match exactly, through their hashes. `userId` keeps one person's bands.
export default defineEventHandler(async (event): Promise<Page<OperationWristbandDto>> => {
  const permission = operationWristbandsAccess.permissions.pii
  await authorize(event, permission)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const query = await getValidatedQuery(event, querySchema.parse)
  const operation = await getOperationOr404(id)
  await authorize(event, permission, operation)

  const table = schema.operationWristbands
  await sealPendingOperationWristbands(id)
  const conditions: (SQL | undefined)[] = [eq(table.operationId, id)]
  if (query.q) {
    const number = normalizeOperationWristbandNumber(query.q)
    const nfc = normalizeOperationWristbandNfcUid(query.q)
    const keys = await operationWristbandKeys()
    conditions.push(or(
      searchContains(schema.users.searchText, query.q),
      likeContains(schema.users.email, query.q),
      number ? eq(table.numberHash, await hashOperationWristbandValue(keys, id, 'number', number)) : undefined,
      isOperationWristbandNfcUid(nfc) ? eq(table.nfcUidHash, await hashOperationWristbandValue(keys, id, 'nfcUid', nfc)) : undefined,
    ))
  }
  if (query.wristbandStatus) conditions.push(eq(table.status, query.wristbandStatus))
  if (query.wristbandSource) conditions.push(eq(table.source, query.wristbandSource))
  if (query.userId) conditions.push(eq(table.userId, query.userId))
  const where = and(...conditions)

  const orderBy = orderByQuery({ createdAt: table.createdAt, status: table.status }, query, { tiebreaker: table.id })
  const { limit, offset } = pageRange(query)
  const [rows, [totals]] = await Promise.all([
    db.select({ band: table }).from(table).leftJoin(schema.users, eq(schema.users.id, table.userId))
      .where(where).orderBy(...orderBy).limit(limit).offset(offset),
    db.select({ total: count() }).from(table).leftJoin(schema.users, eq(schema.users.id, table.userId)).where(where),
  ])
  return paginate({ total: totals?.total ?? 0, query, items: await operationWristbandDtos(rows.map(row => row.band)) })
})
