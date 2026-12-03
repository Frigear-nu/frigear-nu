// `@frigear-nu/help-center/seed`: the settings and pure helpers of the help center seed (`runtime/server/seed.ts`), for
// the app's seed config (`modules.help`) and for later seeds that read the demo articles. No database, no Nitro, no
// faker import. The package ships neutral fallback content only: generic help texts that name no organisation or place.
import { z } from 'zod'
import type { Grant } from '@frigear-nu/auth/grants'
import type { Translated } from '../../types'
import { HELP_SLUG_PATTERN } from '../utils/slug'
import { NEUTRAL_HELP_CATEGORIES, NEUTRAL_HELP_CHECKLISTS } from './neutral'

export { NEUTRAL_HELP_CATEGORIES, NEUTRAL_HELP_CHECKLISTS }

/** Every seeded category and article slug starts with this, like the seeded operations and teams. */
export const SEED_HELP_SLUG_PREFIX = 'demo-'

/** The slug of a seeded category or article: `demo-<key>`. */
export const seedHelpSlug = (key: string): string => `${SEED_HELP_SLUG_PREFIX}${key}`

/** The key of a seeded category or article slug (`demo-<key>`), or `undefined` for another slug. */
export const seedHelpKey = (slug: string): string | undefined =>
  slug.startsWith(SEED_HELP_SLUG_PREFIX) ? slug.slice(SEED_HELP_SLUG_PREFIX.length) : undefined

const translated = z.union([z.string().trim().min(1), z.record(z.string(), z.string().trim().min(1))])
// Short enough that `demo-<key>` stays a valid slug (at most 128 characters).
const key = z.string().regex(HELP_SLUG_PATTERN, 'Use lowercase letters, numbers and dashes.').max(100)

/**
 * Who may read a seeded record, as a grant list: each entry a grant object (`{ kind: 'team', teamKind, minRole }`) or a
 * shorthand: `'public'`, `'signed-in'` or `'role:<name>'`. Checked against the app's grant kinds when the seed plans.
 */
export const helpSeedGrantsSchema = z.array(z.union([
  z.string().regex(/^(?:public|signed-in|role:[^\s:]+)$/, 'Use public, signed-in, role:<name> or a grant object.'),
  z.looseObject({ kind: z.string().min(1) }),
]))

export type HelpSeedGrants = z.input<typeof helpSeedGrantsSchema>

const link = z.object({ label: z.string().trim().min(1), to: z.string().trim().min(1), icon: z.string().optional() })

/** One article of the seed config. `grants` unset inherits the category's; a list narrows it. */
export const helpSeedArticleSchema = z.object({
  key,
  title: translated,
  /** Markdown (MDC for a `cards` FAQ), per language. */
  body: translated,
  icon: z.string().min(1).optional(),
  links: z.array(link).max(10).optional(),
  /** Default `published`: then the title and body need every required language (`requiredLocales`). */
  status: z.enum(['published', 'draft']).default('published'),
  grants: helpSeedGrantsSchema.optional(),
})

/** One category of the seed config, with its articles. */
export const helpSeedCategorySchema = z.object({
  key,
  /** `help` (the help center) or `faq` (the site's FAQ). Default `help`. */
  kind: z.enum(['help', 'faq']).default('help'),
  name: translated,
  description: translated.optional(),
  /** `list` or `accordion` for `help`, `cards` or `accordion` for `faq`. Default: `list` / `cards`. */
  display: z.enum(['list', 'accordion', 'cards']).optional(),
  icon: z.string().min(1).optional(),
  /** The key of a category of the same kind listed earlier, to sit below it. */
  parent: key.optional(),
  /** Default `['public']`. */
  grants: helpSeedGrantsSchema.optional(),
  articles: z.array(helpSeedArticleSchema).default([]),
})

/** One checklist of the seed config: its items are keys of seeded `help` articles. */
export const helpSeedChecklistSchema = z.object({
  name: translated,
  /** The item key of a seeded operation (`modules.operations.items[].key`): the checklist is for its participants. */
  operation: z.string().min(1).optional(),
  /** Default `['signed-in']`. */
  grants: helpSeedGrantsSchema.optional(),
  items: z.array(z.union([key, z.object({ article: key, required: z.boolean().default(true) })])).min(1),
})

export type HelpSeedArticle = z.output<typeof helpSeedArticleSchema>
export type HelpSeedCategory = z.output<typeof helpSeedCategorySchema>
export type HelpSeedChecklist = z.output<typeof helpSeedChecklistSchema>

const counts = z.object({ small: z.number().int().min(0), demo: z.number().int().min(0) })

/** The settings of the help center seed: `modules.help` in the app's seed config. */
export const helpSeedSettings = z.object({
  /**
   * Categories with their articles. Unset: the neutral fallback ({@link NEUTRAL_HELP_CATEGORIES}), trimmed to
   * `articlesPerCategory`. The app's own categories are seeded whole, whatever the size.
   */
  categories: z.array(helpSeedCategorySchema).optional(),
  /**
   * Checklists. Unset with the neutral categories: a first-steps checklist, one per seeded operation and one for staff
   * ({@link NEUTRAL_HELP_CHECKLISTS}). Unset with the app's own categories: none.
   */
  checklists: z.array(helpSeedChecklistSchema).optional(),
  /** The role the neutral staff category and checklist are for (`role:<staffRole>`). */
  staffRole: z.string().min(1).default('admin'),
  /** Articles per neutral category. */
  articlesPerCategory: counts.default({ small: 3, demo: 6 }),
  /** Filler users who have read articles of the checklists, next to the personas. */
  readers: counts.default({ small: 6, demo: 30 }),
})

export type HelpSeedSettings = z.output<typeof helpSeedSettings>

/** A shorthand of {@link helpSeedGrantsSchema} as the grant it stands for. */
export function helpSeedGrant(value: string | Grant): Grant {
  if (typeof value !== 'string') return value as Grant
  if (value === 'public' || value === 'signed-in') return { kind: value }
  return { kind: 'role', role: value.slice('role:'.length) }
}

/** A grant list of the seed config as stored grants. */
export const helpSeedGrants = (value: HelpSeedGrants): Grant[] => value.map(entry => helpSeedGrant(entry as string | Grant))

/**
 * A translated value kept to `locales`: a plain string stays as it is, a map keeps the languages in `locales` that it
 * has, or stays whole when it has none of them. Never translates.
 */
export function helpSeedText(value: Translated, locales: readonly string[]): Translated {
  if (typeof value === 'string') return value
  const kept = Object.fromEntries(locales.flatMap(locale => value[locale]?.trim() ? [[locale, value[locale]!]] : []))
  return Object.keys(kept).length ? kept : value
}

/** The text of `value` in `locale`, else English, else the first one (for a composed name). */
export function helpSeedTextIn(value: Translated, locale: string): string {
  if (typeof value === 'string') return value
  return value[locale] ?? value.en ?? Object.values(value)[0] ?? ''
}
