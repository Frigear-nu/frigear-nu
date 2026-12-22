import type { OAuthScopeDefinition } from '../../types'

/** The scopes about who the user is: shown first, as "Your account". */
const ACCOUNT_SCOPES = new Set(['openid', 'profile', 'email', 'offline_access'])

/** Permissions that belong together on the consent screen. */
export interface ConsentArea {
  /** Unique per list: `account`, `service:<name>`, `resource:<name>` or `other`. */
  key: string
  kind: 'account' | 'service' | 'resource' | 'other'
  /** The service's display name, or the resource: what comes before the `:` of a permission. Unset for `account` and `other`. */
  name?: string
  scopes: OAuthScopeDefinition[]
}

/** `events` for `events:read`, and for the named scope `events` that covers several of its permissions. */
const resourceOf = (scope: string) => scope.split(':')[0]!

/** `help-center` reads "Help center": the title of an area without a translation. */
export function humanizeResource(resource: string): string {
  const words = resource.replace(/[-_.]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * Groups the requested scopes into the areas the consent screen folds them by: the account, then every service and
 * every resource in the order they were asked for, then a bare wildcard. There are no empty areas.
 */
export function groupConsentAreas(scopes: readonly OAuthScopeDefinition[]): ConsentArea[] {
  const areas = new Map<string, ConsentArea>()
  for (const scope of scopes) {
    const resource = resourceOf(scope.name)
    const area: Omit<ConsentArea, 'scopes'> = scope.service
      ? { key: `service:${scope.service}`, kind: 'service', name: scope.service }
      : ACCOUNT_SCOPES.has(scope.name)
        ? { key: 'account', kind: 'account' }
        : resource && resource !== '*'
          ? { key: `resource:${resource}`, kind: 'resource', name: resource }
          : { key: 'other', kind: 'other' }
    const existing = areas.get(area.key)
    if (existing) existing.scopes.push(scope)
    else areas.set(area.key, { ...area, scopes: [scope] })
  }
  const rank = (area: ConsentArea) => area.kind === 'account' ? 0 : area.kind === 'other' ? 2 : 1
  return [...areas.values()].sort((a, b) => rank(a) - rank(b))
}

/** The icons of the areas that have a name in `oauthServer.authorize.areas`. */
const AREA_ICONS: Record<string, string> = {
  'admin': 'i-lucide-layout-dashboard',
  'audit': 'i-lucide-history',
  'audit-export': 'i-lucide-history',
  'campaigns': 'i-lucide-mails',
  'crew': 'i-lucide-hand-heart',
  'dashboard': 'i-lucide-layout-dashboard',
  'documents': 'i-lucide-file-text',
  'events': 'i-lucide-calendar-days',
  'forms': 'i-lucide-clipboard-list',
  'help-center': 'i-lucide-life-buoy',
  'inbox': 'i-lucide-inbox',
  'notifications': 'i-lucide-bell',
  'oauth': 'i-lucide-blocks',
  'operation-wristbands': 'i-lucide-nfc',
  'operations': 'i-lucide-tent',
  'payments': 'i-lucide-credit-card',
  'perks': 'i-lucide-gift',
  'preferences': 'i-lucide-sliders-horizontal',
  'profile': 'i-lucide-contact-round',
  'push': 'i-lucide-smartphone',
  'roles': 'i-lucide-shield',
  'shifts': 'i-lucide-calendar-clock',
  'short-links': 'i-lucide-link',
  'sms': 'i-lucide-message-square-text',
  'sms-pair': 'i-lucide-smartphone',
  'subscriptions': 'i-lucide-badge-check',
  'system-admin': 'i-lucide-server-cog',
  'teams': 'i-lucide-users-round',
  'tickets': 'i-lucide-ticket',
  'users': 'i-lucide-users',
  'wristbands': 'i-lucide-nfc',
}

/** The icon of an area's row: a key for a resource this package does not know. */
export function consentAreaIcon(area: Pick<ConsentArea, 'kind' | 'name'>): string {
  if (area.kind === 'account') return 'i-lucide-user-round'
  if (area.kind === 'service') return 'i-lucide-plug'
  return (area.kind === 'resource' && AREA_ICONS[area.name!]) || 'i-lucide-key-round'
}
