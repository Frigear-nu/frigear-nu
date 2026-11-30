import type { MenuItem } from '@frigear-nu/menu'
import { computed, ref, useLocaleLink, useRoute } from '#imports'
import { useMenu } from '#account/optional'
import { matchArea } from '../../utils/areas'

/** A signed-in area (dashboard, account, admin, ...): a link entry of the `account.dropdown` menu. */
export interface AccountArea {
  id: string
  label: string
  icon?: string
  /** Without the locale prefix: pass it through `useLocaleLink().localize` to link to it. */
  to: string
  /** The route is in this area. */
  active: boolean
}

/**
 * The signed-in areas the user can switch between: the link entries of the `account.dropdown` menu (actions such as
 * sign out and external links are left out), with `active` on the area the route is in. Entries with a `permission`
 * the user lacks are already dropped by the menu. Empty without `@frigear-nu/menu`.
 */
export function useAccountAreas() {
  const route = useRoute()
  const { strip } = useLocaleLink()
  const dropdown = typeof useMenu === 'function' ? useMenu('account.dropdown').data : ref<MenuItem[]>([])

  const links = computed(() => (dropdown.value ?? [])
    .filter((item): item is MenuItem & { to: string } => !!item.to && !item.method && !item.external)
    .map(item => ({ id: item.id ?? item.to, label: item.label, icon: item.icon, to: strip(item.to) })))

  const current = computed(() => matchArea(links.value, strip(route.path)))
  const areas = computed<AccountArea[]>(() => links.value.map(area => ({ ...area, active: area.id === current.value?.id })))

  return { areas, current }
}
