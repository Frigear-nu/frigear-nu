import { createResolver, defineNuxtModule } from 'nuxt/kit'
import { extendMenu } from '@frigear-nu/menu/utils'
import { extendHubDashboard } from '@frigear-nu/dashboard/utils'

/** The page that shows the signed-in user's own Frigear ID (`app/pages/account/frigear-id.vue`). */
export const FRIGEAR_ID_PAGE = '/account/frigear-id'

// The Frigear ID is the website's own (not a package's): its entries in the account navigation and on the dashboard
// hub. Both need `frigear-id:read` (implicit for every signed-in user, `nuxt.config.ts`), like the page and the
// `GET /api/account/id-code` route behind them.
export default defineNuxtModule({
  meta: { name: 'frigear-id' },
  setup(_options, nuxt) {
    const resolver = createResolver(import.meta.url)

    // Right after the overview (0), ahead of Profile (10).
    extendMenu(nuxt, 'account', {
      id: 'frigear-id',
      label: 'Frigear ID',
      labelKey: 'account.frigearId.menu.label',
      description: 'Show your Frigear ID code to staff at the door and at wristband stations.',
      descriptionKey: 'account.frigearId.menu.description',
      icon: 'i-lucide-qr-code',
      to: FRIGEAR_ID_PAGE,
      order: 5,
      permission: 'frigear-id:read',
    })

    extendHubDashboard(nuxt, {
      id: 'website.frigear-id',
      component: resolver.resolve('../app/dashboard/FrigearIdWidget.vue'),
      order: 50,
      size: { cols: 1, minCols: 1, maxCols: 4 },
      permission: 'frigear-id:read',
    })
  },
})
