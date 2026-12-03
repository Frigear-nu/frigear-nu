import { schema } from '@nuxthub/db'
import { and, not, or, sql } from 'drizzle-orm'
import type { SQLWrapper, Table } from 'drizzle-orm'
import { SEED_ID_BASE, SEED_ID_RANGE, defineSeed, matchSeedRows } from '@frigear-nu/module-kit/seed'
import type { SeedContext } from '@frigear-nu/module-kit/seed'
import { checkGrantList } from '@frigear-nu/auth/grants'
import type { Grant, GrantRegistry } from '@frigear-nu/auth/grants'
import type {} from '@frigear-nu/users'
import type { HelpCategoryDisplay, HelpCategoryKind, Translated } from '../../types'
import { defaultHelpDisplay, isHelpDisplayForKind } from '../utils/faq'
import { DEFAULT_REQUIRED_LOCALES, missingTranslations } from '../utils/publish'
import { isValidHelpSlug } from '../utils/slug'
import {
  NEUTRAL_HELP_CATEGORIES,
  NEUTRAL_HELP_CHECKLISTS,
  helpSeedGrants,
  helpSeedSettings,
  helpSeedText,
  helpSeedTextIn,
  seedHelpSlug,
} from '../seed'
import type { HelpSeedCategory, HelpSeedChecklist, HelpSeedGrants, HelpSeedSettings } from '../seed'
import type { NeutralHelpChecklist } from '../seed/neutral'

// The `operations` table exists only when `@frigear-nu/operations` is installed: help-center does not import it.
const operationsTable = (schema as unknown as Record<string, Table | undefined>).operations

/**
 * Help categories (`help` and `faq`) with their articles, checklists over the seeded help articles, and reads of those
 * articles by seeded users. Content comes from `modules.help` in the app's seed config, else from the neutral pools
 * (`seed/neutral.ts`), written per language. Grants are checked against the app's grant kinds (`checkGrantList`): a
 * neutral record whose grant the app has no kind for (`role` without `@frigear-nu/authorization`) is left out, an app
 * record with one fails the plan. `searchText` and `searchBody` are filled by the `reindex` step.
 */
export default defineSeed({
  name: 'help',
  dependsOn: ['users', 'operations'],
  optional: ['operations'],
  tables: [schema.helpCategories, schema.helpArticles, schema.helpChecklists, schema.helpChecklistItems, schema.helpReads],
  settings: helpSeedSettings,
  cleanup: {
    // Rows the app added on demo records, before the demo rows themselves: reads of demo articles and reads by seeded
    // users (their ids are text here), items on demo checklists or pointing at demo articles, and articles filed in a
    // demo category (the category's foreign key would refuse its removal).
    also: [
      matchSeedRows(schema.helpReads, (t, seed) => and(or(seed.marked(t.articleId), seededUserText(t.userId)), not(seed.marked(t.id)))!),
      matchSeedRows(schema.helpChecklistItems, (t, seed) => and(or(seed.marked(t.checklistId), seed.marked(t.articleId)), not(seed.marked(t.id)))!),
      matchSeedRows(schema.helpArticles, (t, seed) => and(seed.marked(t.categoryId), not(seed.marked(t.id)))!),
    ],
  },
  plan(ctx, settings) {
    const env: Env = {
      registry: grantsRegistry(),
      locales: [...new Set([...ctx.locales, ...requiredLocales()])],
      required: requiredLocales(),
      staffId: staffUserId(ctx),
    }
    const neutral = !settings.categories
    const categories = neutral ? neutralCategories(ctx, settings) : settings.categories!
    const articles = planCategories(ctx, env, categories, neutral)
    const checklists = settings.checklists ?? (neutral ? neutralChecklists(ctx, settings) : [])
    const planned = planChecklists(ctx, env, checklists, articles, neutral)
    planReads(ctx, settings, planned, articles)
  },
  validate(plan) {
    const errors: string[] = []
    const registry = grantsRegistry()
    const required = requiredLocales()
    const categories = new Map(plan.rows(schema.helpCategories).map(row => [row.id, row]))
    for (const row of categories.values()) {
      const kind = row.kind as HelpCategoryKind
      if (kind !== 'help' && kind !== 'faq') errors.push(`help_categories ${row.id}: "${row.kind}" is not help or faq.`)
      if (!isHelpDisplayForKind(kind, row.display)) errors.push(`help_categories ${row.id}: "${row.display}" does not suit ${row.kind}.`)
      if (!isValidHelpSlug(row.slug)) errors.push(`help_categories ${row.id}: "${row.slug}" is not a valid slug.`)
      if (row.parentId && categories.get(row.parentId)?.kind !== row.kind) errors.push(`help_categories ${row.id}: the parent is not a seeded category of the same kind.`)
      for (const issue of checkGrantList(registry, (row.grants ?? []) as Grant[])) errors.push(`help_categories ${row.id}: ${issue.message}`)
    }
    const articles = new Map(plan.rows(schema.helpArticles).map(row => [row.id, row]))
    for (const row of articles.values()) {
      if (!categories.has(row.categoryId)) errors.push(`help_articles ${row.id}: its category is not seeded.`)
      if (!row.id.startsWith('hlp_')) errors.push(`help_articles ${row.id}: the id must start with hlp_.`)
      if (!isValidHelpSlug(row.slug)) errors.push(`help_articles ${row.id}: "${row.slug}" is not a valid slug.`)
      if (row.status === 'published' && missingTranslations(row as { title: Translated, body: Translated }, required).length) errors.push(`help_articles ${row.id}: published without every required language (${required.join(', ')}).`)
      if ((row.status === 'published') !== !!row.publishedAt) errors.push(`help_articles ${row.id}: publishedAt must be set exactly when it is published.`)
      if (row.updatedBy !== null && row.updatedBy !== undefined && typeof row.updatedBy !== 'string') errors.push(`help_articles ${row.id}: updatedBy must be text.`)
      for (const issue of checkGrantList(registry, (row.grants ?? []) as Grant[])) errors.push(`help_articles ${row.id}: ${issue.message}`)
    }
    for (const row of plan.rows(schema.helpChecklists)) {
      for (const issue of checkGrantList(registry, (row.grants ?? []) as Grant[])) errors.push(`help_checklists ${row.id}: ${issue.message}`)
    }
    for (const item of plan.rows(schema.helpChecklistItems)) {
      const article = articles.get(item.articleId)
      if (!article) errors.push(`help_checklist_items ${item.id}: the article is not seeded.`)
      else if (categories.get(article.categoryId)?.kind !== 'help') errors.push(`help_checklist_items ${item.id}: an FAQ question cannot be on a checklist.`)
    }
    for (const read of plan.rows(schema.helpReads)) {
      if (!articles.has(read.articleId)) errors.push(`help_reads ${read.id}: the article is not seeded.`)
    }
    return errors
  },
})

type Context = SeedContext<HelpSeedSettings>

type Env = {
  registry: GrantRegistry
  /** The languages texts are kept in: the app's and the required ones. */
  locales: string[]
  /** The languages a published article needs (`requiredLocales`). */
  required: string[]
  /** The admin persona's user id as text (`updatedBy`), else `null`. */
  staffId: string | null
}

/** A seeded article: its id, the kind of its category, and when it was published (`null`: a draft). */
type PlannedArticle = { id: string, kind: HelpCategoryKind, publishedAt: Date | null }

/** A seeded checklist: the articles on it and who may read it. */
type PlannedChecklist = { id: string, articleIds: string[], grants: Grant[], operationId: string | null }

const DAY = 86_400_000

/** `help_reads.userId` holds a seeded user id (900 000 000 to 999 999 999) as text. */
const seededUserText = (column: SQLWrapper) =>
  sql`(length(${column}) = ${String(SEED_ID_BASE).length} and ${column} >= ${String(SEED_ID_BASE)} and ${column} < ${String(SEED_ID_BASE + SEED_ID_RANGE)})`

/** The languages a published article needs: the module's `requiredLocales` (public runtime config). */
function requiredLocales(): string[] {
  const config = useRuntimeConfig() as unknown as { public?: { helpCenter?: { requiredLocales?: string[] } } }
  const locales = config.public?.helpCenter?.requiredLocales
  return locales?.length ? [...locales] : [...DEFAULT_REQUIRED_LOCALES]
}

function staffUserId(ctx: Context): string | null {
  const admin = ctx.services.users.personas().find(persona => persona.roles.includes('admin'))
  return admin ? String(admin.user.id) : null
}

/** A date between `from` and `to` (whole days, `from` when `to` is earlier). */
const between = (ctx: Context, from: Date, to: Date): Date =>
  ctx.at(ctx.rng.int(0, Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY))), from)

const later = (...dates: Date[]): Date => new Date(Math.max(...dates.map(date => date.getTime())))

/** The neutral categories as seed config, each trimmed to `articlesPerCategory`; access becomes grants. */
function neutralCategories(ctx: Context, settings: HelpSeedSettings): HelpSeedCategory[] {
  const perCategory = ctx.count(settings.articlesPerCategory)
  const grantsOf = (access: string | undefined): HelpSeedGrants | undefined =>
    access === undefined ? undefined : [access === 'staff' ? `role:${settings.staffRole}` : access]
  return NEUTRAL_HELP_CATEGORIES.map(category => ({
    key: category.key,
    kind: category.kind,
    name: category.name,
    description: category.description,
    display: category.display,
    icon: category.icon,
    parent: category.parent,
    grants: grantsOf(category.access),
    articles: category.articles.slice(0, perCategory).map(article => ({
      key: article.key,
      title: article.title,
      body: article.body,
      icon: article.icon,
      links: article.links,
      status: article.status ?? 'published',
      grants: grantsOf(article.access),
    })),
  }))
}

/** The neutral checklists: first steps, one per seeded operation, and one for staff. */
function neutralChecklists(ctx: Context, settings: HelpSeedSettings): HelpSeedChecklist[] {
  const one = (checklist: NeutralHelpChecklist, extra: Partial<HelpSeedChecklist> = {}): HelpSeedChecklist => ({
    name: checklist.name,
    grants: [checklist.access === 'staff' ? `role:${settings.staffRole}` : checklist.access],
    items: checklist.items,
    ...extra,
  })
  const perOperation = seededOperations(ctx).map(operation => one(NEUTRAL_HELP_CHECKLISTS.operation, {
    operation: operation.key,
    // "Before you arrive - <operation>", in each language of the name.
    name: Object.fromEntries(Object.entries(NEUTRAL_HELP_CHECKLISTS.operation.name)
      .map(([locale, text]) => [locale, `${text} – ${helpSeedTextIn(operation.name, locale)}`])),
  }))
  return [one(NEUTRAL_HELP_CHECKLISTS.firstSteps), ...perOperation, one(NEUTRAL_HELP_CHECKLISTS.staff)]
}

type SeededOperation = { id: string, key: string, name: Translated }

/** The operations the operations seed made (slug `demo-<key>`), when it is installed. */
function seededOperations(ctx: Context): SeededOperation[] {
  if (!operationsTable) return []
  type OperationRow = { id: string, slug: string, name: Translated }
  return (ctx.refs(operationsTable).all() as unknown as OperationRow[])
    .flatMap(row => row.slug.startsWith('demo-') ? [{ id: row.id, key: row.slug.slice('demo-'.length), name: row.name }] : [])
}

/**
 * The grant list of a record: `fallback` when unset. A list the app has no kinds for fails an app record; for a neutral
 * one it is `false` (the record is left out).
 */
function grantsFor(env: Env, value: HelpSeedGrants | undefined, fallback: Grant[] | null, what: string, neutral: boolean): Grant[] | null | false {
  if (value === undefined) return fallback
  const grants = helpSeedGrants(value)
  const issues = checkGrantList(env.registry, grants)
  if (!issues.length) return grants
  if (neutral) return false
  throw new Error(`[help] ${what}: ${issues.map(issue => issue.message).join(' ')}`)
}

function planCategories(ctx: Context, env: Env, categories: HelpSeedCategory[], neutral: boolean): Map<string, PlannedArticle> {
  const categoryIds = new Map<string, { id: string, kind: HelpCategoryKind }>()
  const articles = new Map<string, PlannedArticle>()
  let sort = 0
  for (const category of categories) {
    const what = `category "${category.key}"`
    if (categoryIds.has(category.key)) throw new Error(`[help] ${what} is listed twice.`)
    const grants = grantsFor(env, category.grants, [{ kind: 'public' }], what, neutral)
    if (!grants) continue
    const kind = category.kind
    const display: HelpCategoryDisplay = category.display ?? defaultHelpDisplay(kind)
    if (!isHelpDisplayForKind(kind, display)) throw new Error(`[help] ${what}: a ${kind} category cannot show as ${display}.`)
    let parentId: string | null = null
    if (category.parent) {
      const parent = categoryIds.get(category.parent)
      if (!parent && neutral) continue
      if (!parent) throw new Error(`[help] ${what}: the parent "${category.parent}" must be a category listed before it.`)
      if (parent.kind !== kind) throw new Error(`[help] ${what}: the parent "${category.parent}" is not a ${kind} category.`)
      parentId = parent.id
    }
    const createdAt = ctx.at(-ctx.rng.int(100, 150))
    const row = ctx.row(schema.helpCategories, {
      id: ctx.id('hlc'),
      slug: seedHelpSlug(category.key),
      name: helpSeedText(category.name, env.locales),
      description: category.description ? helpSeedText(category.description, env.locales) : null,
      parentId,
      ownerType: 'platform',
      ownerId: null,
      grants,
      kind,
      display,
      icon: category.icon ?? null,
      sort: sort++,
      createdAt,
      updatedAt: between(ctx, createdAt, ctx.at('-30d')),
    })
    categoryIds.set(category.key, { id: row.id, kind })
    let articleSort = 0
    for (const article of category.articles) {
      const articleWhat = `article "${article.key}"`
      if (articles.has(article.key)) throw new Error(`[help] ${articleWhat} is listed twice.`)
      const articleGrants = grantsFor(env, article.grants, null, articleWhat, neutral)
      if (articleGrants === false) continue
      const title = helpSeedText(article.title, env.locales)
      const body = helpSeedText(article.body, env.locales)
      let published = article.status === 'published'
      if (published && missingTranslations({ title, body }, env.required).length) {
        // A neutral text lacks a language the app requires: it stays a draft. The app's own content must be complete.
        if (!neutral) throw new Error(`[help] ${articleWhat} is published but lacks a required language (${env.required.join(', ')}); write the title and body in each, or set status: 'draft'.`)
        published = false
      }
      const articleCreated = between(ctx, createdAt, ctx.at('-20d'))
      const publishedAt = published ? between(ctx, articleCreated, ctx.at('+5d', articleCreated)) : null
      const updatedAt = between(ctx, publishedAt ?? articleCreated, ctx.now)
      const id = ctx.id('hlp')
      ctx.row(schema.helpArticles, {
        id,
        categoryId: row.id,
        slug: seedHelpSlug(article.key),
        title,
        body,
        icon: article.icon ?? null,
        links: article.links?.length ? article.links : null,
        status: published ? 'published' : 'draft',
        grants: articleGrants,
        sort: articleSort++,
        publishedAt,
        updatedBy: env.staffId,
        createdAt: articleCreated,
        updatedAt,
      })
      articles.set(article.key, { id, kind, publishedAt })
    }
  }
  return articles
}

function planChecklists(ctx: Context, env: Env, checklists: HelpSeedChecklist[], articles: Map<string, PlannedArticle>, neutral: boolean): PlannedChecklist[] {
  const operations = new Map(seededOperations(ctx).map(operation => [operation.key, operation.id]))
  const planned: PlannedChecklist[] = []
  let sort = 0
  for (const checklist of checklists) {
    const what = `checklist "${helpSeedTextIn(checklist.name, 'en')}"`
    const grants = grantsFor(env, checklist.grants, [{ kind: 'signed-in' }], what, neutral)
    if (!grants) continue
    let operationId: string | null = null
    if (checklist.operation) {
      operationId = operations.get(checklist.operation) ?? null
      if (!operationId) throw new Error(`[help] ${what}: no seeded operation "${checklist.operation}" (seeded: ${[...operations.keys()].join(', ') || 'none'}).`)
    }
    const items = checklist.items.map(item => typeof item === 'string' ? { article: item, required: true } : item)
    const onIt = items.flatMap((item) => {
      const article = articles.get(item.article)
      if (!article && neutral) return []
      if (!article) throw new Error(`[help] ${what}: no seeded article "${item.article}".`)
      if (article.kind !== 'help') throw new Error(`[help] ${what}: "${item.article}" is an FAQ question, which cannot be on a checklist.`)
      return [{ ...item, articleId: article.id }]
    })
    if (new Set(onIt.map(item => item.articleId)).size !== onIt.length) throw new Error(`[help] ${what} lists an article twice.`)
    if (!onIt.length) continue
    const createdAt = ctx.at(-ctx.rng.int(30, 60))
    const row = ctx.row(schema.helpChecklists, {
      id: ctx.id('hck'),
      operationId,
      name: helpSeedText(checklist.name, env.locales),
      grants,
      sort: sort++,
      createdAt,
      updatedAt: between(ctx, createdAt, ctx.at('-7d')),
    })
    onIt.forEach((item, index) => ctx.row(schema.helpChecklistItems, {
      id: ctx.id('hci'),
      checklistId: row.id,
      articleId: item.articleId,
      sort: index,
      required: item.required,
    }))
    planned.push({ id: row.id, articleIds: onIt.map(item => item.articleId), grants, operationId })
  }
  return planned
}

/**
 * Reads of checklist articles: the personas read the checklists open to everyone signed in (the first persona with
 * `admin` the staff ones too), and `readers` filler users read some of them, from a few articles to all. Only published
 * articles are read, after they were published and after the reader joined. Operation checklists are left to the
 * people who take part, whom the help center seed does not know.
 */
function planReads(ctx: Context, settings: HelpSeedSettings, checklists: PlannedChecklist[], articles: Map<string, PlannedArticle>): void {
  const published = new Map([...articles.values()].filter(article => article.publishedAt).map(article => [article.id, article.publishedAt!]))
  const signedIn = checklists.filter(checklist => !checklist.operationId && checklist.grants.some(grant => grant.kind === 'signed-in' || grant.kind === 'public'))
  const staff = checklists.filter(checklist => !checklist.operationId && !signedIn.includes(checklist))
  const personas = ctx.services.users.personas()
  const personaIds = new Set(personas.map(persona => persona.user.id))
  const users = new Map(ctx.refs(schema.users).all().map(user => [user.id!, user]))
  const filler = [...users.keys()].filter(id => !personaIds.has(id))
  const readers: Array<{ userId: number, lists: PlannedChecklist[], share: 'all' | 'some' }> = [
    ...personas.map(persona => ({
      userId: persona.user.id,
      lists: persona.roles.includes('admin') ? [...signedIn, ...staff] : signedIn,
      share: persona.roles.includes('admin') ? 'all' as const : 'some' as const,
    })),
    ...ctx.rng.pickMany(filler, ctx.count(settings.readers)).map(userId => ({ userId, lists: signedIn, share: 'some' as const })),
  ]
  for (const reader of readers) {
    const joined = users.get(reader.userId)?.createdAt
    const done = new Set<string>()
    for (const checklist of reader.lists) {
      const open = checklist.articleIds.filter(id => published.has(id) && !done.has(id))
      if (!open.length) continue
      // In checklist order: a reader works down the list, so the first articles are read most.
      const count = reader.share === 'all' ? open.length : ctx.rng.int(1, open.length)
      for (const articleId of open.slice(0, count)) {
        done.add(articleId)
        const from = later(published.get(articleId)!, joined instanceof Date ? joined : published.get(articleId)!)
        ctx.row(schema.helpReads, { id: ctx.id('hlr'), userId: String(reader.userId), articleId, readAt: between(ctx, from, ctx.now) })
      }
    }
  }
}
