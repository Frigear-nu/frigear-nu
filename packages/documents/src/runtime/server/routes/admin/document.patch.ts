import { idParams } from '@frigear-nu/module-kit/server'
import { documentsAccess } from '../../../access'
import type { AdminDocumentDto } from '../../../../types'

// Edits any of the fields of a folder or a file: title, description, icon, the folder it is in (not inside itself),
// its order and who may see it (`grants: null` is the same as its folder).
export default defineEventHandler(async (event): Promise<AdminDocumentDto> => {
  await authorize(event, documentsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const patch = await readValidatedBody(event, documentsPatchInput.parse)
  const existing = await getDocumentRowOr404(id)
  await authorize(event, documentsAccess.permissions.manage, existing)
  await patchDocumentRow(event, existing, patch)
  return loadAdminDocumentDto(existing.id)
})
