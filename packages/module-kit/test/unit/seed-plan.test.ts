import { describe, expect, it } from 'vitest'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { SeedValidationError, createSeedPlan, defineSeed, resolveSeeds, shiftDate, validateSeedPlan } from '../../src/runtime/seed'
import type { SeedDefinition } from '../../src/runtime/seed'
import { planSeed } from '../../src/runtime/seed/testing'
import { config, makeSeeds, sqliteSchema } from './seed/fixtures'

const seeds = makeSeeds(sqliteSchema)
const now = '2026-11-23'

describe('seed plan', () => {
  it('is deterministic: the same inputs give the same plan hash', async () => {
    const a = await planSeed({ seeds, config, seed: 1, now, size: 'small' })
    const b = await planSeed({ seeds: [...seeds].reverse(), config, seed: 1, now, size: 'small' })
    expect(a.hash()).toBe(b.hash())
    expect(a.rows(sqliteSchema.users)).toEqual(b.rows(sqliteSchema.users))

    const other = await planSeed({ seeds, config, seed: 2, now, size: 'small' })
    expect(other.hash()).not.toBe(a.hash())
    const demo = await planSeed({ seeds, config, seed: 1, now, size: 'demo' })
    expect(demo.rows(sqliteSchema.users).length).toBe(22)
    expect(a.rows(sqliteSchema.users).length).toBe(8)
  })

  it('namespaces each seed: a new seed does not change the rows of the others', async () => {
    const extra = defineSeed({
      name: 'aaa-extra',
      tables: [],
      plan(ctx) {
        // Uses its own RNG and faker heavily.
        for (let index = 0; index < 50; index++) {
          ctx.faker.person.fullName()
          ctx.rng.next()
        }
      },
    })
    const a = await planSeed({ seeds, config, now })
    const b = await planSeed({ seeds: [extra as SeedDefinition, ...seeds], config, now })
    expect(b.hash()).toBe(a.hash())
  })

  it('resolves dependencies: skips seeds with a missing hard dependency, ignores missing optional ones', async () => {
    const plan = await planSeed({ seeds, config, now })
    expect(plan.order).toEqual(['users', 'auth', 'teams'])
    expect(plan.skipped).toEqual([{ name: 'orphan', reason: 'needs not-installed, which is not installed' }])

    const lines: string[] = []
    const chain = ['a', 'b', 'c'].map((name, index) => ({ name, dependsOn: index ? [['a', 'b', 'c'][index - 1]!] : ['gone'], tables: [], plan() {} }))
    const resolved = resolveSeeds(chain, { log: line => lines.push(line) })
    expect(resolved.ordered).toEqual([])
    expect(resolved.skipped.map(seed => seed.name)).toEqual(['a', 'b', 'c'])
    expect(lines).toHaveLength(3)

    expect(() => resolveSeeds([
      { name: 'x', dependsOn: ['y'], tables: [], plan() {} },
      { name: 'y', dependsOn: ['x'], tables: [], plan() {} },
    ])).toThrow('dependency cycle between x, y')
    expect(() => resolveSeeds([{ name: 'x', tables: [], plan() {} }, { name: 'x', tables: [], plan() {} }])).toThrow('two seeds are named "x"')
  })

  it('marks ids: text ids carry _seed_, integer ids are in the reserved range', async () => {
    const plan = await planSeed({ seeds, config, now })
    for (const team of plan.rows(sqliteSchema.teams)) expect(team.id).toMatch(/^team_seed_[0-9a-f]{24}$/)
    const ids = plan.rows(sqliteSchema.users).map(user => user.id!)
    expect(ids[0]).toBe(900_000_000)
    expect(ids.every(id => id >= 900_000_000 && id < 1_000_000_000)).toBe(true)
  })

  it('builds safe emails, phones, translations and dates', async () => {
    const plan = await planSeed({ seeds, config, now })
    const users = plan.rows(sqliteSchema.users)
    expect(users[0]).toMatchObject({ email: 'admin@example.test', name: 'Demo Admin', password: 'hash', verified: true })
    expect(users[0]!.createdAt).toEqual(new Date('2026-10-24T00:00:00Z'))
    // A Date in a plain integer column is epoch milliseconds.
    expect(users[0]!.lastSeenMs).toBe(Date.parse('2026-11-22T00:00:00Z'))
    for (const user of users.slice(2)) {
      expect(user.email).toMatch(/^[a-z0-9.]+@example\.test$/)
      expect(user.phone).toMatch(/^\+45 0\d \d\d \d\d \d\d$/)
    }
    expect(plan.rows(sqliteSchema.teams)[0]!.name).toEqual({ da: 'Bar North (da)', en: 'Bar North' })
    expect(plan.logins.map(login => login.email)).toEqual(['admin@example.test', 'crew@example.test'])

    const single = await planSeed({ seeds, config: { ...config, locales: ['en'] }, now })
    expect(single.rows(sqliteSchema.teams)[0]!.name).toBe('Bar North')
    expect(shiftDate(new Date('2026-01-31T00:00:00Z'), '+1mo').toISOString()).toBe('2026-03-03T00:00:00.000Z')
    expect(shiftDate(new Date('2026-01-01T00:00:00Z'), '-30min').toISOString()).toBe('2025-12-31T23:30:00.000Z')
  })

  it('maps Danish letters in emails and keeps them unique', async () => {
    const seed = defineSeed({
      name: 'people',
      tables: [sqliteSchema.users],
      plan(ctx) {
        for (const name of ['Jens Østergaard', 'Jens Østergaard', 'Åse Lærke']) {
          ctx.row(sqliteSchema.users, { id: ctx.userId(), email: ctx.email(name), name, createdAt: ctx.now })
        }
      },
    })
    const plan = await planSeed({ seeds: [seed as SeedDefinition], now })
    expect(plan.rows(sqliteSchema.users).map(user => user.email)).toEqual([
      'jens.oestergaard@example.test',
      'jens.oestergaard.2@example.test',
      'aase.laerke@example.test',
    ])
  })

  it('refuses a domain that is not reserved, a real email and a dialable phone', async () => {
    await expect(createSeedPlan({ seeds, config: { emailDomain: 'gmail.com' }, now })).rejects.toThrow('is not reserved')
    await expect(createSeedPlan({ seeds, config: { phone: { prefix: '45', undialable: '0' } }, now })).rejects.toThrow('phone.prefix')

    const leaky = defineSeed({
      name: 'leaky',
      tables: [sqliteSchema.users],
      plan(ctx) {
        ctx.row(sqliteSchema.users, { id: ctx.userId(), email: 'someone@gmail.com', name: 'x', phone: '+45 12 34 56 78', createdAt: ctx.now })
      },
    })
    const error = await planSeed({ seeds: [leaky as SeedDefinition], config, now }).catch(error => error)
    expect(error).toBeInstanceOf(SeedValidationError)
    expect(error.errors).toContain('users.email: someone@gmail.com is not on a reserved domain')
    expect(error.errors).toContain('users.phone: +45 12 34 56 78 is not an undialable seed number')

    const noPhone = defineSeed({ name: 'phones', tables: [], plan: ctx => void ctx.phone() })
    await expect(planSeed({ seeds: [noPhone as SeedDefinition], now })).rejects.toThrow('ctx.phone() needs `phone`')
  })

  it('finds not-null columns no seed fills, duplicate uniques and unmarked ids', async () => {
    const things = sqliteTable('things', {
      id: text().primaryKey(),
      slug: text().notNull().unique(),
      title: text().notNull(),
      body: text().notNull().default(''),
      count: integer(),
    })
    const broken = defineSeed({
      name: 'things',
      tables: [things],
      plan(ctx) {
        ctx.row(things, { id: ctx.id('thg'), slug: 'demo-a' } as never)
        ctx.row(things, { id: 'thg_123', slug: 'demo-a', title: 't' })
      },
      validate: plan => plan.rows(things).length > 1 ? ['too many things'] : [],
    })
    const plan = await createSeedPlan({ seeds: [broken as SeedDefinition], now })
    const error = await validateSeedPlan(plan).catch(error => error)
    expect(error.errors).toEqual(expect.arrayContaining([
      'things.title: not null and no seed provides it',
      'things.id: [things] seed rows need a marked id from ctx.id(prefix), got "thg_123"',
      'things: duplicate (slug) = ["demo-a"]',
      '[things] too many things',
    ]))
    expect(error.message).toContain('the plan is invalid')

    // A decoration that fills the column fixes it.
    const filler = defineSeed({ name: 'filler', dependsOn: ['things'], tables: [], plan: ctx => ctx.decorate(things, () => ({ title: 'filled' })) })
    const fixed = await createSeedPlan({ seeds: [broken as SeedDefinition, filler as SeedDefinition], now })
    const second = await validateSeedPlan(fixed).catch(error => error)
    expect(second.errors).not.toContain('things.title: not null and no seed provides it')
  })

  it('rejects rows for tables the seed did not declare, and unknown columns', async () => {
    const stray = defineSeed({ name: 'stray', tables: [], plan: ctx => void ctx.row(sqliteSchema.teams, { id: ctx.id('t'), slug: 's', name: 'n' }) })
    await expect(planSeed({ seeds: [stray as SeedDefinition], now })).rejects.toThrow('teams is not in the seed\'s tables')
    const unknown = defineSeed({ name: 'unknown', tables: [sqliteSchema.teams], plan: ctx => void ctx.row(sqliteSchema.teams, { id: ctx.id('t'), slug: 's', name: 'n', nope: 1 } as never) })
    await expect(planSeed({ seeds: [unknown as SeedDefinition], now })).rejects.toThrow('teams.nope: no such column')
  })

  it('parses settings with the seed\'s schema and refs by name', async () => {
    const plan = await planSeed({ seeds, config: { ...config, modules: { users: { filler: { small: 1, demo: 2 } } } }, now })
    expect(plan.rows(sqliteSchema.users)).toHaveLength(3)
    await expect(planSeed({ seeds, config: { ...config, modules: { users: { filler: 'x' } } }, now })).rejects.toThrow('[users] invalid settings')

    const reader = defineSeed({
      name: 'reader',
      dependsOn: ['teams'],
      tables: [],
      plan(ctx) {
        expect(ctx.refs.teams!.count()).toBe(3)
        expect(ctx.refs.teamMembers!.count()).toBe(9)
        expect(ctx.refs(sqliteSchema.teams).first({ slug: 'demo-team-2' })?.slug).toBe('demo-team-2')
      },
    })
    await planSeed({ seeds: [...seeds, reader as SeedDefinition], config, now })
  })
})
