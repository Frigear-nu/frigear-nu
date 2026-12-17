/** An Iconify icon: its collection (`lucide`) and its name in that collection (`map-pin`). */
export type IconId = { prefix: string, name: string }

/**
 * Iconify collections whose prefix has a hyphen. `i-material-symbols-home` is ambiguous without them; the longest
 * prefix wins.
 */
const HYPHENATED_PREFIXES = [
  'material-symbols-light',
  'material-symbols',
  'fluent-emoji-high-contrast',
  'fluent-emoji-flat',
  'fluent-emoji',
  'simple-icons',
  'flat-color-icons',
  'line-md',
  'svg-spinners',
  'vscode-icons',
  'game-icons',
  'file-icons',
  'flag-icons',
  'circle-flags',
  'fa6-brands',
  'fa6-regular',
  'fa6-solid',
  'fa-brands',
  'fa-regular',
  'fa-solid',
  'skill-icons',
  'token-branded',
  'mdi-light',
  'ant-design',
  'radix-icons',
  'akar-icons',
  'icon-park-outline',
  'icon-park-solid',
  'icon-park-twotone',
  'icon-park',
  'gravity-ui',
  'system-uicons',
  'heroicons-outline',
  'heroicons-solid',
].sort((a, b) => b.length - a.length)

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function valid(prefix: string, name: string): IconId | null {
  return SEGMENT.test(prefix) && SEGMENT.test(name) ? { prefix, name } : null
}

/**
 * Reads an icon written as `prefix:name`, `i-prefix:name` or `i-prefix-name`. A bare word (`calendar`, `map-pin`) is
 * a search term, not an icon, and gives `null`.
 */
export function parseIconId(input: string | null | undefined): IconId | null {
  const value = (input ?? '').trim().toLowerCase()
  const hasClass = value.startsWith('i-')
  const body = hasClass ? value.slice(2) : value
  const colon = body.indexOf(':')
  if (colon > 0) return valid(body.slice(0, colon), body.slice(colon + 1))
  if (!hasClass) return null
  const known = HYPHENATED_PREFIXES.find(prefix => body.startsWith(`${prefix}-`) && body.length > prefix.length + 1)
  if (known) return valid(known, body.slice(known.length + 1))
  const dash = body.indexOf('-')
  return dash > 0 ? valid(body.slice(0, dash), body.slice(dash + 1)) : null
}

/** The value `IconInput` stores: `i-lucide:map-pin`. */
export function toStoredIcon(id: IconId | string): string {
  return typeof id === 'string' ? `i-${id}` : `i-${id.prefix}:${id.name}`
}

/**
 * The name to render a stored value with. `i-material-symbols-home` becomes `i-material-symbols:home`, so the
 * hyphenated collection is found; anything else stays as stored.
 */
export function normalizeIconName(stored: string): string {
  if (!stored.startsWith('i-') || stored.includes(':')) return stored
  const body = stored.slice(2)
  const known = HYPHENATED_PREFIXES.find(prefix => body.startsWith(`${prefix}-`) && body.length > prefix.length + 1)
  return known ? `i-${known}:${body.slice(known.length + 1)}` : stored
}

/** Icons offered before anything is typed, as Iconify ids. */
export const SUGGESTED_ICONS = [
  'star', 'heart', 'info', 'calendar', 'clock', 'user', 'users', 'house',
  'map-pin', 'mail', 'phone', 'message-circle', 'file-text', 'image', 'music', 'ticket',
  'tent', 'sun', 'coffee', 'shield', 'settings', 'bell', 'flag', 'gift',
  'link', 'sparkles', 'book-open', 'camera', 'megaphone', 'party-popper', 'hand-heart', 'lightbulb',
].map(name => `lucide:${name}`)

/** The suggestions within the allowed collections (`'all'` allows every one). */
export function suggestedIcons(libraries: 'all' | string[]): string[] {
  return libraries === 'all' ? SUGGESTED_ICONS : SUGGESTED_ICONS.filter(id => libraries.includes(id.split(':')[0]!))
}
