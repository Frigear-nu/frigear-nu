import { db, schema } from '@nuxthub/db'
import { asc, inArray } from 'drizzle-orm'
import { isoDate } from '@frigear-nu/module-kit/server'
import { operationWristbandsAccess } from '../../../../access'
import { isCurrentOperation } from '../../../../utils/status'
import type { OperationStatus, OperationWristbandOperationDto, Translated } from '../../../../../types'

// The current operations (not wrapped up or archived, and not ended) staff may hand out wristbands at, soonest first:
// what the pairing station of the mobile app picks from. `operation-wristbands:pii`, so a staff token needs no
// `operations:manage` to list them.
export default defineEventHandler(async (event): Promise<OperationWristbandOperationDto[]> => {
  const permission = operationWristbandsAccess.permissions.pii
  await authorize(event, permission)
  const table = schema.operations
  const rows = await db.select().from(table)
    .where(inArray(table.status, ['planning', 'active'] satisfies OperationStatus[]))
    .orderBy(asc(table.startsAt), asc(table.id))
  const now = Date.now()
  const current = rows.filter(row => isCurrentOperation(row, now))
  // The permission has no record policy today; a host's policy may still narrow it per operation.
  const allowed = await Promise.all(current.map(row => allows(event, permission, row)))
  return current.filter((_, index) => allowed[index]).map(row => ({
    id: row.id,
    slug: row.slug,
    name: row.name as Translated,
    status: row.status as OperationStatus,
    startsAt: isoDate(row.startsAt),
    endsAt: isoDate(row.endsAt),
  }))
})
