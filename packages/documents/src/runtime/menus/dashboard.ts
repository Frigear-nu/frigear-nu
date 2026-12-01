import { defineMenuItem, defineMenuSource, extendMenuItem } from '@frigear-nu/menu/utils'
import { useRuntimeConfig } from '#imports'

// Only registered when `@frigear-nu/menu` is installed and there is a browse page (see `module.ts`): the documents area
// of the signed-in hub's `dashboard` menu. Every signed-in user holds `documents:read`; what they see is decided per
// document.
export default defineMenuSource(() => {
  const config = useRuntimeConfig().public.documents as { pages?: { browse?: string } } | undefined
  if (!config?.pages?.browse) return

  extendMenuItem('dashboard', defineMenuItem({
    id: 'documents',
    label: 'Documents',
    labelKey: 'documents.menu.browse.label',
    description: 'Handbooks, guides and files shared with you.',
    descriptionKey: 'documents.menu.browse.description',
    icon: 'i-lucide-folder-open',
    to: config.pages.browse,
    order: 45,
  }))
})
