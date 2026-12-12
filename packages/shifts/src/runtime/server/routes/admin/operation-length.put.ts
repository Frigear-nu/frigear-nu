import { db, schema } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { notFound } from '@frigear-nu/module-kit/server'
import { shiftLengthRuleSchema } from '../../../utils/length-rule'

export default defineEventHandler(async (event) => {
  const { operationId } = await shiftsLengthRuleTarget(event)
  const rule = await readValidatedBody(event, shiftLengthRuleSchema.parse)
  const [saved] = await db.update(schema.operations).set(rule).where(eq(schema.operations.id, operationId)).returning({ id: schema.operations.id })
  if (!saved) throw notFound('Operation not found.')
  return rule
})
