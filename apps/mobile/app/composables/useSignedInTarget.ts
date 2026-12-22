import type { RouteLocationNormalized } from 'vue-router'

/** The page in `?redirect=` (where a guarded page sent the visitor from), only when it is a path of the app. */
export function redirectQuery(route: Pick<RouteLocationNormalized, 'query'>): string | undefined {
  const { redirect } = route.query
  return typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : undefined
}

/** Where a signed-in visitor of the public home goes: the page they came from, else the Home tab. */
export function useSignedInTarget() {
  const { tabs } = useMobileTabs()
  const localePath = useLocalePath()
  return (route: Pick<RouteLocationNormalized, 'query'>): string =>
    redirectQuery(route) ?? localePath(tabs.value.find(tab => tab.id === 'home')?.to ?? '/account')
}
