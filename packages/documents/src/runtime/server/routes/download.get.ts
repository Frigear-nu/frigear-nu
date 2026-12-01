import { idParams, notFound } from '@frigear-nu/module-kit/server'

// A file the caller may see, as an attachment (`serveDocumentFile`). Hidden and missing files are both 404. Anonymous
// callers download public files only; the response is cached publicly only for those.
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, idParams().parse)
  const reader = await documentsReader(event)
  const byId = documentsById(await listDocumentRows())
  const row = byId.get(id)
  if (!row || row.kind !== 'file' || !(await isDocumentVisible(row, byId, reader))) throw notFound('The document does not exist.')
  return serveDocumentFile(event, row, { public: isDocumentPublic(row, byId) })
})
