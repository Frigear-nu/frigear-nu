// How the pages show a document: its icon and its size. Framework free.

type Shown = { kind: string, icon?: string | null, contentType?: string | null }

/** The icon of a document: its own, else one for a folder or by the file's type. */
export function documentIconOf(document: Shown): string {
  if (document.icon) return document.icon
  if (document.kind === 'folder') return 'i-lucide-folder'
  const type = document.contentType ?? ''
  if (type === 'application/pdf') return 'i-lucide-file-text'
  if (type.startsWith('image/')) return 'i-lucide-file-image'
  if (/spreadsheet|excel|csv/.test(type)) return 'i-lucide-file-spreadsheet'
  if (/presentation|powerpoint/.test(type)) return 'i-lucide-presentation'
  if (/word|opendocument\.text|text\//.test(type)) return 'i-lucide-file-text'
  if (type === 'application/zip') return 'i-lucide-file-archive'
  return 'i-lucide-file'
}

/** A file size for people: `840 B`, `12 kB`, `3.4 MB`, in the locale's number format. */
export function formatDocumentSize(bytes: number | null | undefined, locale = 'en'): string {
  if (bytes === null || bytes === undefined) return ''
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  return new Intl.NumberFormat(locale, { style: 'unit', unit: units[unit], unitDisplay: 'short', maximumFractionDigits: unit && value < 10 ? 1 : 0 }).format(value)
}

/** How a document's audience reads in a list: what applies, said in one word. */
export type DocumentAccessStatus = 'public' | 'inherit' | 'managers' | 'restricted'

/**
 * `public` when anonymous visitors see it, `inherit` when it is the same as its folder, `managers` when the list that
 * applies is empty (only people who manage documents see it), `restricted` otherwise.
 */
export function documentAccessStatus(document: { public: boolean, grants: unknown[] | null, effectiveGrants: unknown[] }): DocumentAccessStatus {
  if (document.public) return 'public'
  if (document.grants === null) return document.effectiveGrants.length ? 'inherit' : 'managers'
  return document.grants.length ? 'restricted' : 'managers'
}
