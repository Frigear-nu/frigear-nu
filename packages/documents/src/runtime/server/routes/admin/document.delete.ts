import { idParams, noContent } from '@frigear-nu/module-kit/server'
import { documentsAccess } from '../../../access'

// Deletes a file, or a folder with everything in it, and their stored files.
export default defineEventHandler(async (event) => {
  await authorize(event, documentsAccess.permissions.manage)
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const existing = await getDocumentRowOr404(id)
  await authorize(event, documentsAccess.permissions.manage, existing)
  await deleteDocumentRows(existing)
  return noContent(event)
})
