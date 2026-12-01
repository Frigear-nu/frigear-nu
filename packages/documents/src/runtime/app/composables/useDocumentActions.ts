import type { DropdownMenuItem } from '@nuxt/ui'
import DocumentFormSlideover from '../components/DocumentFormSlideover.vue'
import DocumentMoveModal from '../components/DocumentMoveModal.vue'
import type { AdminDocumentDto, DocumentDto, DocumentKind } from '../../../types'
import { documentsApi } from '../../utils/api'
import { documentSubtree } from '../../utils/tree'
import { $fetch, navigateTo, useAction, useConfirmDialog, useDocumentsTranslate, useErrorToast, useModuleT, useOverlay, useToast } from '#imports'

export type DocumentMenuOptions = {
  /** Every document, for the folder pickers and for what a folder delete removes. */
  documents: () => AdminDocumentDto[]
  /** Opens a folder (the admin page browses into it). */
  open?: (folder: AdminDocumentDto) => unknown
  /** Runs after a document was changed or deleted (refresh the list). */
  onChanged?: () => unknown
}

/**
 * What staff can do with documents: `create` (a folder, or an upload, in a slideover; resolves with the saved document,
 * or `false` when cancelled), `edit`, `move` (to another folder, in a dialog), `remove` (confirms first and says how
 * many documents a folder takes with it), `drop` (uploads dropped files into a folder as they are: named after the file,
 * same as the folder, or managers only at the top level), `download` and `menu(document)`: Open, Edit, Move | Delete.
 */
export function useDocumentActions() {
  const t = useModuleT('documents')
  const tr = useDocumentsTranslate()
  const overlay = useOverlay()
  const confirm = useConfirmDialog()
  const { run } = useAction()
  const toast = useToast()
  const showError = useErrorToast()

  async function create(kind: DocumentKind, parentId: string | null, documents: AdminDocumentDto[]): Promise<AdminDocumentDto | false> {
    return await overlay.create(DocumentFormSlideover, { destroyOnClose: true, props: { kind, parentId, documents } }).open() as AdminDocumentDto | false
  }

  async function edit(document: AdminDocumentDto, documents: AdminDocumentDto[]): Promise<AdminDocumentDto | false> {
    return await overlay.create(DocumentFormSlideover, { destroyOnClose: true, props: { kind: document.kind, parentId: document.parentId, document, documents } }).open() as AdminDocumentDto | false
  }

  async function move(document: AdminDocumentDto, documents: AdminDocumentDto[]): Promise<AdminDocumentDto | false> {
    return await overlay.create(DocumentMoveModal, { destroyOnClose: true, props: { document, documents } }).open() as AdminDocumentDto | false
  }

  /**
   * Uploads files dropped on a folder, one after the other, without a form: the server names each after its file and
   * lets it follow the folder (managers only at the top level). One toast for what was uploaded, one per failure.
   * Resolves with the uploaded documents.
   */
  async function drop(files: File[], parentId: string | null): Promise<AdminDocumentDto[]> {
    const uploaded: AdminDocumentDto[] = []
    for (const file of files) {
      const body = new FormData()
      body.append('file', file)
      body.append('meta', JSON.stringify({ parentId }))
      try {
        uploaded.push(await $fetch<AdminDocumentDto>(documentsApi.admin.files, { method: 'POST', body }))
      }
      catch (e) {
        showError(e, t('admin.dropFailed', 'Could not upload {name}', { name: file.name }))
      }
    }
    if (uploaded.length === 1) toast.add({ title: t('form.uploaded', 'Uploaded {name}', { name: tr(uploaded[0]!.title) || uploaded[0]!.filename || '' }), color: 'success', icon: 'i-lucide-check' })
    else if (uploaded.length > 1) toast.add({ title: t('admin.dropUploaded', 'Uploaded {count} files', { count: uploaded.length }), color: 'success', icon: 'i-lucide-check' })
    return uploaded
  }

  /** Downloads a file through the browser (the route answers with an attachment). */
  function download(document: Pick<DocumentDto, 'id'>) {
    return navigateTo(documentsApi.download(document.id), { external: true })
  }

  async function remove(document: AdminDocumentDto, documents: AdminDocumentDto[]): Promise<boolean> {
    const name = tr(document.title)
    const inside = document.kind === 'folder' ? documentSubtree(documents, document.id).length - 1 : 0
    const confirmed = await confirm({
      title: t('admin.deleteTitle', 'Delete {name}?', { name }),
      description: document.kind === 'folder'
        ? inside
          ? t('admin.deleteFolderDescription', 'The folder and the {count} folders and files in it are deleted for good, with their files.', { count: inside })
          : t('admin.deleteEmptyFolderDescription', 'The empty folder is deleted for good.')
        : t('admin.deleteFileDescription', 'The file is deleted for good. Links to it stop working.'),
      confirmText: document.kind === 'folder' ? t('admin.deleteFolder', 'Delete folder') : t('admin.deleteFile', 'Delete file'),
      destructive: true,
    })
    if (!confirmed) return false
    const done = await run(
      // 204: resolves with no body, so map success to `true` (`run` resolves `undefined` on failure).
      () => $fetch(documentsApi.admin.document(document.id), { method: 'DELETE' }).then(() => true),
      { success: t('admin.deleted', 'Deleted {name}', { name }), error: t('admin.deleteFailed', 'Could not delete {name}', { name }) },
    )
    return done === true
  }

  function menu(document: AdminDocumentDto, options: DocumentMenuOptions): DropdownMenuItem[][] {
    const changed = async (result: unknown) => {
      if (result) await options.onChanged?.()
    }
    const open: DropdownMenuItem[] = [document.kind === 'folder'
      ? { label: t('admin.openFolder', 'Open folder'), icon: 'i-lucide-folder-open', onSelect: () => options.open?.(document) }
      : { label: t('download', 'Download'), icon: 'i-lucide-download', onSelect: () => download(document) }]
    const edits: DropdownMenuItem[] = [
      { label: document.kind === 'folder' ? t('admin.editFolder', 'Edit folder') : t('admin.editFile', 'Edit file'), icon: 'i-lucide-pencil', onSelect: async () => changed(await edit(document, options.documents())) },
      { label: t('admin.move', 'Move to folder'), icon: 'i-lucide-folder-input', onSelect: async () => changed(await move(document, options.documents())) },
    ]
    const destructive: DropdownMenuItem[] = [{
      label: document.kind === 'folder' ? t('admin.deleteFolder', 'Delete folder') : t('admin.deleteFile', 'Delete file'),
      icon: 'i-lucide-trash-2',
      color: 'error',
      onSelect: async () => changed(await remove(document, options.documents())),
    }]
    return [open, edits, destructive]
  }

  return { create, edit, move, remove, drop, download, menu }
}
