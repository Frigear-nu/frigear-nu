import { documentsAccess } from '../../../access'
import type { AdminDocumentDto } from '../../../../types'

// Every folder and file with its own grant list, the list that applies and whether it is public. The admin page browses
// this list itself.
export default defineEventHandler(async (event): Promise<AdminDocumentDto[]> => {
  await authorize(event, documentsAccess.permissions.manage)
  const rows = await listDocumentRows()
  const byId = documentsById(rows)
  return rows.map(row => toAdminDocumentDto(row, byId))
})
