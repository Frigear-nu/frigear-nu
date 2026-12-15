import { eq } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import { idParams, notFound } from '@frigear-nu/module-kit/server'
import { z } from 'zod'
import { assemblyYearSchema, authorizeAssemblySubmission } from '../../../utils/assembly-applications'

const bodySchema = z.object({ year: assemblyYearSchema.nullable() })

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'cache-control', 'private, no-store')
  await authorize(event, 'forms:manage')
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const { year } = await readValidatedBody(event, bodySchema.parse)
  await authorizeAssemblySubmission(event, id)
  const submissions = schema.formSubmissions
  const [record] = await db.update(submissions).set({ assemblyYear: year })
    .where(eq(submissions.id, id)).returning({ year: submissions.assemblyYear })
  if (!record) throw notFound('Assembly application not found.')
  return record
})
