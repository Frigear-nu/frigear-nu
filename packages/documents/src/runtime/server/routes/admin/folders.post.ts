import { created } from '@frigear-nu/module-kit/server'
import { documentsAccess } from '../../../access'
import type { AdminDocumentDto } from '../../../../types'

// Creates a folder. Left without `grants`, a folder inside another is the same as it; one at the top level is for
// managers only until someone is granted.
export default defineEventHandler(async (event): Promise<AdminDocumentDto> => {
  const principal = await authorize(event, documentsAccess.permissions.manage)
  const input = await readValidatedBody(event, documentsFolderInput.parse)
  const row = await createDocumentFolderRow(event, input, principal)
  return created(event, await loadAdminDocumentDto(row.id))
})
