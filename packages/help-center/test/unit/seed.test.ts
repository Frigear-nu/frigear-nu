import { beforeEach, describe, expect, it, vi } from 'vitest'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { z } from 'zod'
import { createGrantRegistry, defineGrantKind, publicGrantSchema, signedInGrantSchema } from '@frigear-nu/auth/grants'
import type { Grant, GrantKindDefinition } from '@frigear-nu/auth/grants'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import type { SeedConfig, SeedDefinition } from '@frigear-nu/module-kit/seed'
import { planSeed } from '@frigear-nu/module-kit/seed/testing'
import type { UsersSeedPersona, UsersSeedServices } from '@frigear-nu/users'
import * as helpSchema from '../../src/runtime/server/db/schema.sqlite'
import { missingTranslations } from '../../src/runtime/utils/publish'
import { isHelpDisplayForKind } from '../../src/runtime/utils/faq'
import { isValidHelpSlug } from '../../src/runtime/utils/slug'
import { seedHelpKey } from '../../src/runtime/seed'

const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
  email: text().notNull().unique(),
  name: text().notNull(),
  createdAt: integer({ mode: 'timestamp' }).notNull(),
})
// The columns of `@frigear-nu/operations` the help seed reads (help-center does not import operations).
const operations = sqliteTable('operations', {
  id: text().primaryKey(),
  slug: text().notNull().unique(),
  name: text({ mode: 'json' }).notNull(),
})
vi.mock('@nuxthub/db', () => ({ schema: { ...helpSchema, users, operations } }))

const kind = <G extends Grant>(name: string, schema: z.ZodType<G>) =>
  defineGrantKind<G>(name, { schema, matches: () => false, members: () => [] }) as unknown as GrantKindDefinition
const roleKind = kind('role', z.strictObject({ kind: z.literal('role'), role: z.string().min(1) }))
const teamKind = kind('team', z.strictObject({ kind: z.literal('team'), teamKind: z.string(), minRole: z.string() }))
const baseKinds = [kind('public', publicGrantSchema), kind('signed-in', signedInGrantSchema)]

// The app's grant kinds (auth's `grantsRegistry`) and the module's public runtime config.
let grantKinds: GrantKindDefinition[] = [...baseKinds, roleKind]
let requiredLocales: string[] | undefined
vi.stubGlobal('grantsRegistry', () => createGrantRegistry(grantKinds))
vi.stubGlobal('useRuntimeConfig', () => ({ public: { helpCenter: { requiredLocales } } }))

const { default: helpSeed } = await import('../../src/runtime/server/seed')
const { helpCategories, helpArticles, helpChecklists, helpChecklistItems, helpReads } = helpSchema

/** A stand-in for the users seed with its `ctx.services.users` contract: the personas, then 40 filler people. */
const usersSeed = defineSeed({
  name: 'users',
  tables: [users],
  services: (): UsersSeedServices => {
    const personas: UsersSeedPersona[] = []
    return {
      personas: () => [...personas],
      persona: key => personas.find(persona => persona.key === key)!,
      addPersona: persona => void personas.push(persona),
    }
  },
  plan(ctx) {
    for (const persona of ctx.config.personas ?? []) {
      const user = { id: ctx.userId(), email: ctx.email(persona.key), name: persona.key, createdAt: ctx.at('-120d') }
      ctx.row(users, user)
      ctx.services.users.addPersona({ key: persona.key, roles: persona.roles ?? [], config: persona, user })
    }
    for (let index = 0; index < 40; index++) {
      ctx.row(users, { id: ctx.userId(), email: ctx.email(`filler ${index}`), name: `Filler ${index}`, createdAt: ctx.at('-60d') })
    }
  },
}) as SeedDefinition

/** A stand-in for the operations seed: two neutral operations (`demo-operation-1`, `demo-operation-2`). */
const operationsSeed = defineSeed({
  name: 'operations',
  tables: [operations],
  plan(ctx) {
    for (const key of ['operation-1', 'operation-2']) {
      ctx.row(operations, { id: ctx.id('opr'), slug: `demo-${key}`, name: { da: `Operation ${key.slice(-1)}`, en: `Operation ${key.slice(-1)}` } })
    }
  },
}) as SeedDefinition

const now = '2027-03-01T00:00:00.000Z'
const personas = [{ key: 'admin', roles: ['admin'] }, { key: 'member' }]

const plan = (config: SeedConfig = {}, options: { size?: 'small' | 'demo', withOperations?: boolean } = {}) => planSeed({
  seeds: options.withOperations === false ? [helpSeed as SeedDefinition, usersSeed] : [helpSeed as SeedDefinition, usersSeed, operationsSeed],
  config: { locales: ['da', 'en'], personas, ...config },
  now,
  size: options.size,
})

type CategoryRow = typeof helpCategories.$inferInsert
type ArticleRow = typeof helpArticles.$inferInsert

describe('help seed', () => {
  beforeEach(() => {
    grantKinds = [...baseKinds, roleKind]
    requiredLocales = undefined
  })

  it('seeds neutral categories of both kinds with hlp_ articles in every required language', async () => {
    const result = await plan()
    const categories = result.rows(helpCategories) as CategoryRow[]
    expect(categories.map(row => seedHelpKey(row.slug!))).toEqual([
      'getting-started', 'using-the-app', 'taking-part', 'your-account', 'for-staff', 'faq', 'contact',
    ])
    expect(new Set(categories.map(row => row.kind))).toEqual(new Set(['help', 'faq']))
    expect(categories.find(row => row.display === 'cards')?.kind).toBe('faq')
    for (const row of categories) {
      expect(row.id).toMatch(/^hlc_seed_/)
      expect(isValidHelpSlug(row.slug!)).toBe(true)
      expect(isHelpDisplayForKind(row.kind as 'help' | 'faq', row.display)).toBe(true)
      expect(row.ownerType).toBe('platform')
    }
    const child = categories.find(row => row.slug === 'demo-using-the-app')!
    expect(child.parentId).toBe(categories.find(row => row.slug === 'demo-getting-started')!.id)

    const articles = result.rows(helpArticles) as ArticleRow[]
    // small: three articles per category at most (`using-the-app` has two).
    expect(articles).toHaveLength(3 * 6 + 2)
    const admin = result.rows(users).find(user => user.email === 'admin@example.test')!
    for (const row of articles) {
      expect(row.id).toMatch(/^hlp_seed_/)
      expect(row.updatedBy).toBe(String(admin.id))
      expect(row.searchText ?? '').toBe('')
      expect(row.searchBody ?? '').toBe('')
      if (row.status === 'published') {
        expect(missingTranslations({ title: row.title!, body: row.body! })).toEqual([])
        expect(row.publishedAt!.getTime()).toBeLessThanOrEqual(new Date(now).getTime())
      }
      else {
        expect(row.publishedAt).toBeNull()
      }
    }
    expect(articles.some(row => row.status === 'draft')).toBe(true)
    expect(articles.find(row => row.slug === 'demo-create-an-account')!.title).toEqual({ da: 'Opret en konto', en: 'Create an account' })
  })

  it('restricts some categories and articles to signed-in users and to a role', async () => {
    const result = await plan()
    const categories = result.rows(helpCategories) as CategoryRow[]
    const grantsOf = (slug: string) => categories.find(row => row.slug === slug)!.grants
    expect(grantsOf('demo-getting-started')).toEqual([{ kind: 'public' }])
    expect(grantsOf('demo-taking-part')).toEqual([{ kind: 'signed-in' }])
    expect(grantsOf('demo-for-staff')).toEqual([{ kind: 'role', role: 'admin' }])
    const articles = result.rows(helpArticles) as ArticleRow[]
    const article = (slug: string) => articles.find(row => row.slug === slug)!
    expect(article('demo-create-an-account').grants).toBeNull()
    expect(article('demo-complete-your-profile').grants).toEqual([{ kind: 'signed-in' }])
    expect(article('demo-faq-staff-contact').grants).toEqual([{ kind: 'role', role: 'admin' }])
  })

  it('uses the staffRole setting for the staff records', async () => {
    const result = await plan({ modules: { help: { staffRole: 'coordinator' } } })
    const staff = (result.rows(helpCategories) as CategoryRow[]).find(row => row.slug === 'demo-for-staff')!
    expect(staff.grants).toEqual([{ kind: 'role', role: 'coordinator' }])
  })

  it('leaves out the neutral role records when the app has no role grant kind', async () => {
    grantKinds = [...baseKinds]
    const result = await plan()
    const slugs = (result.rows(helpCategories) as CategoryRow[]).map(row => row.slug)
    expect(slugs).not.toContain('demo-for-staff')
    expect((result.rows(helpArticles) as ArticleRow[]).map(row => row.slug)).not.toContain('demo-faq-staff-contact')
    expect(result.rows(helpChecklists).every(row => !(row.grants as Grant[]).some(grant => grant.kind === 'role'))).toBe(true)
  })

  it('points checklists at seeded help articles: first steps, one per operation and one for staff', async () => {
    const result = await plan({}, { size: 'demo' })
    const checklists = result.rows(helpChecklists)
    expect(checklists).toHaveLength(4)
    expect(checklists.filter(row => row.operationId)).toHaveLength(2)
    expect(checklists.find(row => row.operationId)!.name).toEqual({ da: 'Inden du møder ind – Operation 1', en: 'Before you arrive – Operation 1' })
    const articles = new Map((result.rows(helpArticles) as ArticleRow[]).map(row => [row.id, row]))
    const categories = new Map((result.rows(helpCategories) as CategoryRow[]).map(row => [row.id, row]))
    const items = result.rows(helpChecklistItems)
    expect(items.length).toBeGreaterThan(0)
    for (const item of items) {
      expect(item.id).toMatch(/^hci_seed_/)
      const article = articles.get(item.articleId)!
      expect(article).toBeDefined()
      expect(categories.get(article.categoryId)!.kind).toBe('help')
    }
    const withoutOperations = await plan({}, { withOperations: false })
    expect(withoutOperations.rows(helpChecklists).every(row => row.operationId === null)).toBe(true)
  })

  it('records reads of published checklist articles by personas and filler users, once per article', async () => {
    const result = await plan({}, { size: 'demo' })
    const reads = result.rows(helpReads)
    const articles = new Map((result.rows(helpArticles) as ArticleRow[]).map(row => [row.id, row]))
    const userIds = new Set(result.rows(users).map(user => String(user.id)))
    expect(new Set(reads.map(read => read.userId)).size).toBe(30 + 2)
    const pairs = new Set<string>()
    for (const read of reads) {
      expect(read.id).toMatch(/^hlr_seed_/)
      expect(userIds.has(read.userId)).toBe(true)
      const article = articles.get(read.articleId)!
      expect(article.status).toBe('published')
      expect(read.readAt!.getTime()).toBeGreaterThanOrEqual(article.publishedAt!.getTime())
      expect(pairs.has(`${read.userId}:${read.articleId}`)).toBe(false)
      pairs.add(`${read.userId}:${read.articleId}`)
    }
  })

  it('keeps one language when the app has one and requires only it', async () => {
    requiredLocales = ['en']
    const result = await plan({ locales: ['en'] })
    const article = (result.rows(helpArticles) as ArticleRow[]).find(row => row.slug === 'demo-sign-in')!
    expect(article.title).toEqual({ en: 'Sign in' })
    expect(article.status).toBe('published')
  })

  it('keeps a neutral article a draft when the app requires a language the pool lacks', async () => {
    requiredLocales = ['da', 'en', 'de']
    const articles = (await plan()).rows(helpArticles) as ArticleRow[]
    expect(articles.every(row => row.status === 'draft' && row.publishedAt === null)).toBe(true)
  })

  it('seeds the app\'s categories, articles and checklists from modules.help', async () => {
    const help = {
      categories: [
        {
          key: 'guides',
          name: { da: 'Vejledninger', en: 'Guides' },
          grants: ['signed-in'],
          articles: [
            { key: 'first', title: { da: 'Først', en: 'First' }, body: { da: 'Tekst', en: 'Text' } },
            { key: 'leads', title: { da: 'Ledere', en: 'Leads' }, body: { da: 'Tekst', en: 'Text' }, grants: [{ kind: 'team', teamKind: 'bar', minRole: 'lead' }] },
            { key: 'later', title: { en: 'Later' }, body: { en: 'Text' }, status: 'draft' },
          ],
        },
        { key: 'questions', kind: 'faq', name: 'FAQ', articles: [{ key: 'q1', title: { da: 'Spørgsmål', en: 'Question' }, body: { da: 'Svar', en: 'Answer' } }] },
      ],
      checklists: [{ name: { da: 'Start', en: 'Start' }, operation: 'operation-2', items: ['first', { article: 'leads', required: false }] }],
    }
    grantKinds = [...baseKinds, roleKind, teamKind]
    const result = await plan({ modules: { help } })
    const categories = result.rows(helpCategories) as CategoryRow[]
    expect(categories.map(row => [row.slug, row.kind, row.display])).toEqual([
      ['demo-guides', 'help', 'list'], ['demo-questions', 'faq', 'cards'],
    ])
    expect(categories[1]!.grants).toEqual([{ kind: 'public' }])
    const articles = result.rows(helpArticles) as ArticleRow[]
    expect(articles.map(row => [row.slug, row.status])).toEqual([
      ['demo-first', 'published'], ['demo-leads', 'published'], ['demo-later', 'draft'], ['demo-q1', 'published'],
    ])
    const [checklist] = result.rows(helpChecklists)
    expect(checklist!.operationId).toBe(result.rows(operations).find(row => row.slug === 'demo-operation-2')!.id)
    expect(result.rows(helpChecklistItems).map(item => item.required)).toEqual([true, false])
  })

  it('refuses app content that breaks the module\'s rules', async () => {
    const category = (extra: Record<string, unknown>) => ({ modules: { help: { categories: [{ key: 'guides', name: 'Guides', ...extra }] } } })
    await expect(plan(category({ grants: ['role:admin', { kind: 'galaxy' }] }))).rejects.toThrow(/Unknown grant kind "galaxy"/)
    await expect(plan(category({ display: 'cards' }))).rejects.toThrow(/cannot show as cards/)
    await expect(plan(category({ articles: [{ key: 'a', title: { en: 'A' }, body: { en: 'B' } }] }))).rejects.toThrow(/lacks a required language/)
    const faqOnChecklist = {
      modules: {
        help: {
          categories: [{ key: 'questions', kind: 'faq', name: 'FAQ', articles: [{ key: 'q1', title: { da: 'S', en: 'Q' }, body: { da: 'S', en: 'A' } }] }],
          checklists: [{ name: 'Start', items: ['q1'] }],
        },
      },
    }
    await expect(plan(faqOnChecklist)).rejects.toThrow(/FAQ question/)
    await expect(plan({ modules: { help: { categories: [], checklists: [{ name: 'Start', operation: 'nope', items: ['x'] }] } } })).rejects.toThrow(/no seeded operation "nope"/)
  })

  it('is deterministic for the same seed number', async () => {
    const a = await plan({}, { size: 'demo' })
    const b = await plan({}, { size: 'demo' })
    expect(a.rows(helpArticles)).toEqual(b.rows(helpArticles))
    expect(a.rows(helpReads)).toEqual(b.rows(helpReads))
  })
})
