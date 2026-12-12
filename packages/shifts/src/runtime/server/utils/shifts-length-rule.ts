import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { apiError, idParams, notFound } from '@frigear-nu/module-kit/server'
import type { H3Event } from 'h3'
import { shiftsAccess } from '../../access'
import { shiftLengthViolation } from '../../utils/length-rule'

export async function shiftsLengthRule(operationId: string) {
  const operations = schema.operations
  const [rule] = await db.select({ minShiftMinutes: operations.minShiftMinutes, maxShiftMinutes: operations.maxShiftMinutes })
    .from(operations).where(eq(operations.id, operationId)).limit(1)
  if (!rule) throw notFound('Operation not found.')
  return rule
}

export async function shiftsLengthRuleTarget(event: H3Event) {
  await authorize(event, shiftsAccess.permissions.manage)
  const { operationId } = await getValidatedRouterParams(event, idParams('operationId').parse)
  const rule = await shiftsLengthRule(operationId)
  await authorize(event, shiftsAccess.permissions.manage, { operationId })
  return { operationId, rule }
}

export async function shiftsCheckLengths(operationId: string, shifts: { startsAt: Date, endsAt: Date }[]) {
  const rule = await shiftsLengthRule(operationId)
  for (const shift of shifts) {
    const violation = shiftLengthViolation(rule, shift.startsAt, shift.endsAt)
    if (violation) {
      throw apiError(409, 'shift_length_out_of_range', `The operation's ${violation.bound} shift length is ${violation.minutes} minutes.`, {
        ...violation, startsAt: shift.startsAt.toISOString(), endsAt: shift.endsAt.toISOString(),
      })
    }
  }
}
