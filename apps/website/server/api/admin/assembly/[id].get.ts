import { eq } from 'drizzle-orm'
import { db, schema } from '@nuxthub/db'
import type { FormDefinition } from '@frigear-nu/forms'
import { idParams, notFound } from '@frigear-nu/module-kit/server'
import type { AssemblyPublicationDto } from '../../../../shared/assembly/applications'
import { generalAssemblyYear } from '../../../../shared/assembly/year'
import { authorizeAssemblySubmission } from '../../../utils/assembly-applications'

export default defineEventHandler(async (event): Promise<AssemblyPublicationDto> => {
  setResponseHeader(event, 'cache-control', 'private, no-store')
  await authorize(event, 'forms:manage')
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const submission = await authorizeAssemblySubmission(event, id)
  const submissions = schema.formSubmissions
  const [record] = await db.select({ year: submissions.assemblyYear }).from(submissions).where(eq(submissions.id, id)).limit(1)
  if (!record) throw notFound('Assembly application not found.')
  const suggestedYear = Number(generalAssemblyYear(submission.createdAt))
  const hasDisclosure = (submission.definitionSnapshot as FormDefinition).steps.some(step => step.fields.some(field => field.key === 'assemblyMemberDisclosure' && field.type === 'markdown'))
  return { ...record, suggestedYear, hasDisclosure }
})
