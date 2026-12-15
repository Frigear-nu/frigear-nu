import { z } from 'zod'
import { assemblyYearSchema, listAssemblyApplications, requireAssemblyMember } from '../../../utils/assembly-applications'

const paramsSchema = z.object({
  kind: z.enum(['applications', 'applicants']),
  year: z.string().regex(/^\d{4}$/).transform(Number).pipe(assemblyYearSchema),
})
const querySchema = z.object({ locale: z.enum(['da', 'en']).default('da') })

export default defineEventHandler(async (event) => {
  await requireAssemblyMember(event)
  const { kind, year } = await getValidatedRouterParams(event, paramsSchema.parse)
  const { locale } = await getValidatedQuery(event, querySchema.parse)
  return listAssemblyApplications(kind, year, locale)
})
