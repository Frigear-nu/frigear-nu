import { notFound } from '@frigear-nu/module-kit/server'
import { documentChain, compareDocuments } from '../../utils/tree'
import type { DocumentsBrowseDto } from '../../../types'
import type { DocumentRow } from '../utils/documents'

// A folder (`?parent=<id>`, the top level without it), the folders on the way down to it and the folders and files in it
// the caller may see. A document is visible when the list that applies to it and to every folder above it admits the
// caller (`documentsReader`); anonymous callers see public ones only. A hidden folder answers 404, the same as a missing
// one, so the response never tells that it exists.
export default defineEventHandler(async (event): Promise<DocumentsBrowseDto> => {
  const { parent } = await getValidatedQuery(event, documentsBrowseQuery.parse)
  const reader = await documentsReader(event)
  const rows = await listDocumentRows()
  const byId = documentsById(rows)

  let folder: DocumentRow | null = null
  let breadcrumb: DocumentRow[] = []
  if (parent) {
    const row = byId.get(parent)
    if (!row || row.kind !== 'folder' || !(await isDocumentVisible(row, byId, reader))) throw notFound('The folder does not exist.')
    folder = row
    breadcrumb = (documentChain(row, byId) ?? [row]).reverse()
  }

  const items: DocumentRow[] = []
  for (const row of rows) {
    if (row.parentId !== (folder?.id ?? null)) continue
    if (await isDocumentVisible(row, byId, reader)) items.push(row)
  }
  const label = (row: DocumentRow) => typeof row.title === 'string' ? row.title : Object.values(row.title as Record<string, string>)[0] ?? ''
  items.sort(compareDocuments(label))

  return {
    folder: folder ? toDocumentDto(folder) : null,
    breadcrumb: breadcrumb.map(toDocumentDto),
    items: items.map(toDocumentDto),
  }
})
