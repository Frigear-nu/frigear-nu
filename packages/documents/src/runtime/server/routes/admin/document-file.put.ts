import { badRequest, idParams } from '@frigear-nu/module-kit/server'
import { documentsAccess } from '../../../access'
import type { AdminDocumentDto } from '../../../../types'

// Replaces the stored file of a file document (multipart, a `file` part): the new upload is checked like a new one,
// stored under a new path, and the old file is deleted from Blob once the row points at the new one.
export default defineEventHandler(async (event): Promise<AdminDocumentDto> => {
  await authorize(event, documentsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const existing = await getDocumentRowOr404(id)
  await authorize(event, documentsAccess.permissions.manage, existing)
  if (existing.kind !== 'file') throw badRequest('A folder has no file to replace.')
  const upload = await readDocumentUpload(event)
  const stored = await putDocumentBlob(existing.id, upload)
  await replaceDocumentFileRow(existing, stored)
  return loadAdminDocumentDto(existing.id)
})
