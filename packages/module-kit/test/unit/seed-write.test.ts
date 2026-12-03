import { describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { defineSeed, insertChunkSize, removeSeedRows, seedStepStatus, writeSeed, writeSeedStep } from '../../src/runtime/seed'
import type { SeedDatabase, SeedDefinition } from '../../src/runtime/seed'
import { planSeed } from '../../src/runtime/seed/testing'
import { PG_DDL, config, dumpSqlite, makeSeeds, openSqlite, pgSchema, sqliteSchema } from './seed/fixtures'

const seeds = makeSeeds(sqliteSchema)
const now = '2026-11-23'

describe('seed write (sqlite)', () => {
  it('writes step by step exactly what one run writes, and a second run writes nothing', async () => {
    const all = openSqlite()
    await writeSeed(all.db, await planSeed({ seeds, config, now, size: 'demo' }))

    const stepped = openSqlite()
    const order = (await planSeed({ seeds, config, now, size: 'demo' })).order
    for (const step of order) {
      // A fresh plan per step, as each request of the admin card makes, writing only that step's rows.
      await writeSeedStep(stepped.db, await planSeed({ seeds, config, now, size: 'demo', writing: step }), step)
    }
    expect(dumpSqlite(stepped.sqlite)).toEqual(dumpSqlite(all.sqlite))
    expect(dumpSqlite(all.sqlite).users).toHaveLength(22)
    // The decoration of `auth` landed on the users rows, with the real value in the users step.
    expect(dumpSqlite(all.sqlite).users!.every(user => user.password === 'hash' && user.verified === 1)).toBe(true)

    const again = await writeSeed(all.db, await planSeed({ seeds, config, now, size: 'demo' }))
    expect(again.flatMap(step => step.tables).every(table => table.inserted === 0)).toBe(true)

    const status = await seedStepStatus(all.db, await planSeed({ seeds, config, now, size: 'demo' }))
    expect(status.map(step => [step.step, step.state])).toEqual([['users', 'done'], ['auth', 'done'], ['teams', 'done']])
  })

  it('resumes a step that failed halfway', async () => {
    const { db, sqlite } = openSqlite()
    const plan = await planSeed({ seeds, config, now })
    await writeSeedStep(db, plan, 'users')
    await writeSeedStep(db, plan, 'teams')
    sqlite.exec(`delete from teams where slug = 'demo-team-3'; delete from team_members where rowid % 2 = 0; delete from users where id > 900000004`)
    const status = await seedStepStatus(db, plan)
    expect(status.map(step => step.state)).toEqual(['partial', 'done', 'partial'])

    const users = await writeSeedStep(db, plan, 'users')
    expect(users.tables[0]).toMatchObject({ table: 'users', planned: 8, existing: 5, inserted: 3 })
    const teams = await writeSeedStep(db, plan, 'teams')
    expect(teams.tables).toEqual([
      { table: 'teams', planned: 3, existing: 2, inserted: 1 },
      { table: 'team_members', planned: 9, existing: 0, inserted: 9 },
    ])
    expect((await seedStepStatus(db, plan)).every(step => step.state === 'done')).toBe(true)
  })

  it('keeps every insert under 100 bound parameters', async () => {
    const wide = sqliteTable('wide', Object.fromEntries(Array.from({ length: 7 }, (_, index) => [`c${index}`, text()])) as Record<string, ReturnType<typeof text>>)
    expect(insertChunkSize(wide)).toBe(14)
    expect(insertChunkSize(sqliteSchema.users)).toBe(11)
    const { db, stats } = openSqlite()
    const many = defineSeed({
      name: 'many',
      tables: [sqliteSchema.users],
      plan(ctx) {
        for (let index = 0; index < 250; index++) ctx.row(sqliteSchema.users, { id: ctx.userId(), email: ctx.email(`user ${index}`), name: `User ${index}`, createdAt: ctx.now })
      },
    })
    const result = await writeSeed(db, await planSeed({ seeds: [many as SeedDefinition], now }))
    expect(result[0]!.tables[0]!.inserted).toBe(250)
    expect(stats.maxParams).toBeLessThanOrEqual(100)
    expect(stats.statements.filter(statement => statement.startsWith('insert')).length).toBe(Math.ceil(250 / 11))
  })

  it('refuses to write next to ids the app made close to the reserved range, or another seed\'s rows', async () => {
    const near = openSqlite()
    near.sqlite.exec(`insert into users (id, email, name, created_at) values (899500000, 'real@example.test', 'Real', 0)`)
    await expect(writeSeedStep(near.db, await planSeed({ seeds, config, now }), 'users')).rejects.toThrow('within 1000000 of the reserved seed range')
    await expect(writeSeedStep(near.db, await planSeed({ seeds, config, now }), 'users')).rejects.toMatchObject({ name: 'SeedRefusedError', code: 'seed_id_range' })

    const other = openSqlite()
    await writeSeed(other.db, await planSeed({ seeds, config, now, seed: 1 }))
    await expect(writeSeedStep(other.db, await planSeed({ seeds, config, now, seed: 2 }), 'teams')).rejects.toThrow('seed row(s) this plan does not have')
    await expect(writeSeedStep(other.db, await planSeed({ seeds, config, now, seed: 2 }), 'teams')).rejects.toMatchObject({ name: 'SeedRefusedError', code: 'seed_foreign_rows' })
  })

  it('removes only seed rows, last seed first, with cleanup.also', async () => {
    const { db, sqlite, stats } = openSqlite()
    sqlite.exec(`insert into users (id, email, name, created_at) values (1, 'real@example.test', 'Real user', 0);
      insert into teams (id, slug, name) values ('team_0123456789abcdef0123456789abcdef', 'real', '"Real"');
      insert into team_members (team_id, user_id, role) values ('team_0123456789abcdef0123456789abcdef', 1, 'lead');
      insert into reminders (team_id, note) values ('team_0123456789abcdef0123456789abcdef', 'real reminder');`)
    const plan = await planSeed({ seeds, config, now })
    await writeSeed(db, plan)
    // The app made a reminder for a seed team: there is no foreign key, so cleanup.also removes it.
    const seedTeam = plan.rows(sqliteSchema.teams)[0]!.id
    sqlite.prepare('insert into reminders (team_id, note) values (?, ?)').run(seedTeam!, 'app-made')
    // An id that merely contains "seed" without the marker stays.
    sqlite.exec(`insert into teams (id, slug, name) values ('teamxseedx1', 'seedish', '"Seedish"')`)

    stats.statements.length = 0
    const removed = await removeSeedRows(db, plan.definitions)
    expect(removed).toEqual([
      { table: 'reminders', deleted: 1 },
      { table: 'team_members', deleted: 9 },
      { table: 'teams', deleted: 3 },
      { table: 'users', deleted: 8 },
    ])
    expect(stats.statements.some(statement => /truncate|drop/i.test(statement))).toBe(false)
    const left = dumpSqlite(sqlite)
    expect(left.users!.map(user => user.id)).toEqual([1])
    expect(left.teams!.map(team => team.slug).sort()).toEqual(['real', 'seedish'])
    expect(left.team_members).toHaveLength(1)
    expect(left.reminders!.map(reminder => reminder.note)).toEqual(['real reminder'])

    // Removing one step only.
    await writeSeed(db, plan)
    expect((await removeSeedRows(db, plan.definitions, { step: 'teams' })).map(result => result.table)).toEqual(['reminders', 'team_members', 'teams'])
    expect(dumpSqlite(sqlite).users).toHaveLength(9)
  })
})

describe('seed write (PGlite)', () => {
  it('writes, resumes and removes on postgres with the same seeds', async () => {
    const client = new PGlite()
    await client.exec(PG_DDL)
    const db = drizzlePglite({ client, casing: 'snake_case' }) as unknown as SeedDatabase
    const pgSeeds = makeSeeds(pgSchema)
    const plan = await planSeed({ seeds: pgSeeds, config: { ...config, locales: ['en'] }, now })

    await client.exec(`insert into users (email, name, created_at) values ('real@example.test', 'Real', now()); insert into teams (id, slug, name) values ('team_x', 'real', 'Real')`)
    await writeSeed(db, plan)
    const users = await client.query<{ id: number, created_at: Date, last_seen_ms: string | null }>('select id, created_at, last_seen_ms from users order by id')
    expect(users.rows).toHaveLength(9)
    expect(users.rows[1]!.created_at.toISOString()).toBe('2026-10-24T00:00:00.000Z')
    expect(Number(users.rows[1]!.last_seen_ms)).toBe(Date.parse('2026-11-22T00:00:00Z'))
    expect((await writeSeed(db, plan)).flatMap(step => step.tables).every(table => table.inserted === 0)).toBe(true)

    // The serial sequence did not move: the app's next user stays far below the range.
    const next = await client.query<{ id: number }>(`insert into users (email, name, created_at) values ('next@example.test', 'Next', now()) returning id`)
    expect(next.rows[0]!.id).toBe(2)

    const removed = await removeSeedRows(db, plan.definitions)
    expect(removed.reduce((sum, table) => sum + table.deleted, 0)).toBe(8 + 3 + 9)
    expect((await client.query('select id from users')).rows).toHaveLength(2)
    expect((await client.query('select id from teams')).rows).toEqual([{ id: 'team_x' }])
    await client.close()
  })
})
