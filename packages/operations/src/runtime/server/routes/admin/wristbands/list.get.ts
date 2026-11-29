import { db, schema } from '@nuxthub/db'
import { and, count, eq, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { z } from 'zod'
import { idParams, likeContains, orderByQuery, pageQuery, pageRange, paginate, searchContains } from '@frigear-nu/module-kit/server'
import type { Page } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../../access'
import { OPERATION_WRISTBAND_STATUSES, normalizeOperationWristbandNfcUid } from '../../../../utils/wristbands'
import type { OperationWristbandDto } from '../../../../../types'

const querySchema = pageQuery({
  sort: ['createdAt', 'number', 'status'],
  defaultSort: 'createdAt',
  filters: {
    // Not `status`: the operation page shares its URL query between the tabs (crew filters by `status`).
    wristbandStatus: z.enum(OPERATION_WRISTBAND_STATUSES).optional(),
  },
})

// The wristbands of an operation, newest first by default. `q` searches the person's name (and nickname) and email,
// the printed number and the NFC UID (with or without separators).
export default defineEventHandler(async (event): Promise<Page<OperationWristbandDto>> => {
  const permission = operationWristbandsAccess.permissions.pii
  await authorize(event, permission)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const query = await getValidatedQuery(event, querySchema.parse)
  const operation = await getOperationOr404(id)
  await authorize(event, permission, operation)

  const table = schema.operationWristbands
  const conditions: (SQL | undefined)[] = [eq(table.operationId, id)]
  if (query.q) {
    const nfc = normalizeOperationWristbandNfcUid(query.q)
    conditions.push(or(
      searchContains(schema.users.searchText, query.q),
      likeContains(schema.users.email, query.q),
      likeContains(table.number, query.q),
      nfc ? likeContains(table.nfcUid, nfc) : undefined,
    ))
  }
  if (query.wristbandStatus) conditions.push(eq(table.status, query.wristbandStatus))
  const where = and(...conditions)

  const orderBy = orderByQuery({ createdAt: table.createdAt, number: table.number, status: table.status }, query, { tiebreaker: table.id })
  const { limit, offset } = pageRange(query)
  const [rows, [totals]] = await Promise.all([
    db.select({ band: table }).from(table).leftJoin(schema.users, eq(schema.users.id, table.userId))
      .where(where).orderBy(...orderBy).limit(limit).offset(offset),
    db.select({ total: count() }).from(table).leftJoin(schema.users, eq(schema.users.id, table.userId)).where(where),
  ])
  return paginate({ total: totals?.total ?? 0, query, items: await operationWristbandDtos(rows.map(row => row.band)) })
})
