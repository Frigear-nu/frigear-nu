import { defineMenuItem, defineMenuSource, extendMenuItem } from '@frigear-nu/menu/utils'
import { useRuntimeConfig } from '#imports'
import { auditAccess } from '../access'

// Only registered when `@frigear-nu/menu` is installed and there is a staff page (see `module.ts`), in the Settings
// group of the admin sidebar. Hidden without `audit:pii`; the page and the API check it themselves.
export default defineMenuSource(() => {
  const config = useRuntimeConfig().public.auditLog as { pages?: { admin?: string } } | undefined
  if (!config?.pages?.admin) return

  extendMenuItem('admin.nav.settings', defineMenuItem({
    id: 'audit-log-admin',
    label: 'Audit log',
    labelKey: 'audit.menu.admin.label',
    description: 'Who downloaded, changed and reached what, and when.',
    descriptionKey: 'audit.menu.admin.description',
    icon: 'i-lucide-scroll-text',
    to: config.pages.admin,
    permission: auditAccess.permissions.pii,
    order: 60,
  }))
})
