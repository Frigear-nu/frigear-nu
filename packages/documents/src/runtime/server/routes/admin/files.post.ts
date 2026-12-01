import { created, validationError } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import { documentsAccess } from '../../../access'
import type { AdminDocumentDto } from '../../../../types'

// Uploads a file: multipart with a `file` part and a `meta` part holding the JSON of the fields (`title` defaults to the
// file name). The file is typed by its bytes (`readDocumentUpload`), stored in Blob under `documents/<id>/`, and deleted
// again when the row cannot be written.
export default defineEventHandler(async (event): Promise<AdminDocumentDto> => {
  const principal = await authorize(event, documentsAccess.permissions.manage)
  const upload = await readDocumentUpload(event)
  const parsed = documentsFileMetaInput.safeParse(upload.meta)
  if (!parsed.success) throw validationError(parsed.error.issues.map(issue => ({ path: issue.path, message: issue.message })), 'Invalid fields')
  const meta = parsed.data
  await assertDocumentsUploadParent(meta.parentId)
  const id = newId('doc')
  const stored = await putDocumentBlob(id, upload)
  await createDocumentFileRow(event, id, meta, stored, documentUploadTitle(meta, upload.filename), principal)
  return created(event, await loadAdminDocumentDto(id))
})
