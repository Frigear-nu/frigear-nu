import { defineMenuItem, defineMenuSource, extendMenuItem } from '@frigear-nu/menu/utils'
import { useRuntimeConfig } from '#imports'
import { documentsAccess } from '../access'

// Only registered when `@frigear-nu/menu` is installed and there is a staff page (see `module.ts`), as an `admin.nav`
// source (the Manage group). The page and the API check `documents:manage` themselves.
export default defineMenuSource(() => {
  const config = useRuntimeConfig().public.documents as { pages?: { admin?: string } } | undefined
  if (!config?.pages?.admin) return

  extendMenuItem('admin.nav', defineMenuItem({
    id: 'documents-admin',
    label: 'Documents',
    labelKey: 'documents.menu.admin.label',
    description: 'Upload files into folders and decide who may see them.',
    descriptionKey: 'documents.menu.admin.description',
    icon: 'i-lucide-folder-open',
    to: config.pages.admin,
    permission: documentsAccess.permissions.manage,
    order: 38,
  }))
})
