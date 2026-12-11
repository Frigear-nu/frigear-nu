import { blob } from '@nuxthub/blob'
import { idParams, notFound } from '@frigear-nu/module-kit/server'
import { assemblyMediaType } from '../../../utils/assembly-application-dtos'
import { findAssemblyFundingFile, requireAssemblyMember } from '../../../utils/assembly-applications'

export default defineEventHandler(async (event) => {
  await requireAssemblyMember(event)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const file = await findAssemblyFundingFile(id)
  const type = file && assemblyMediaType(file.fieldKey, file.contentType)
  if (!file || !type) throw notFound('Application image not found.')
  const stored = await blob.get(file.pathname)
  if (!stored) throw notFound('Application image not found.')

  setResponseHeader(event, 'content-type', file.contentType)
  setResponseHeader(event, 'x-content-type-options', 'nosniff')
  setResponseHeader(event, 'content-security-policy', 'sandbox')
  if (type === 'logo-pdf') setResponseHeader(event, 'content-disposition', 'attachment; filename="logo.pdf"')
  return stored
})
