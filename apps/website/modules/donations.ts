import { createResolver, defineNuxtModule } from 'nuxt/kit'
import { registerAccess } from '@frigear-nu/auth/utils'
import { extendMenu } from '@frigear-nu/menu/utils'
import { registerDatabaseTable } from '@frigear-nu/module-kit/utils'
import { donationsAccess } from '../shared/donations-access'

export default defineNuxtModule({
  meta: { name: 'website-donations' },
  setup(_options, nuxt) {
    registerAccess(nuxt, donationsAccess)
    registerDatabaseTable(nuxt, {
      resolver: createResolver(import.meta.url),
      schema: dialect => `../server/db/donations.${dialect}`,
    })
    extendMenu(nuxt, 'admin.nav', {
      id: 'website-donations',
      label: 'Donations',
      labelKey: 'donationsAdmin.title',
      icon: 'i-lucide-hand-heart',
      to: '/admin/donations',
      order: 65,
      permission: donationsAccess.permissions.manage,
    })
  },
})
