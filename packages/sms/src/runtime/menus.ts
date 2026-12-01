import { defineMenuItem, defineMenuSource, extendMenuItem } from '@frigear-nu/menu/utils'
import { useRuntimeConfig } from '#imports'
import type { SmsPublicConfig } from '../types'

// Only registered when `@frigear-nu/menu` is installed (see `module.ts`). One item for the whole area, in the Settings
// group of the admin sidebar; the pages switch between providers, numbers, phones and messages with tabs.
export default defineMenuSource(() => {
  const config = useRuntimeConfig().public.sms as SmsPublicConfig | undefined
  if (!config?.pages?.admin) return
  extendMenuItem('admin.nav.settings', defineMenuItem({
    id: 'sms-admin',
    label: 'SMS',
    labelKey: 'sms.menu.admin.label',
    description: 'Providers, numbers and phones that send and receive text messages.',
    descriptionKey: 'sms.menu.admin.description',
    icon: 'i-lucide-message-square-text',
    to: config.pages.admin,
    order: 45,
    permission: 'system-admin:access',
  }))
})
