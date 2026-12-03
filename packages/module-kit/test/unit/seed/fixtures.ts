import { DatabaseSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/sqlite-proxy'
import { integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { bigint, boolean, integer as pgInteger, pgTable, primaryKey as pgPrimaryKey, serial, text as pgText, timestamp, uniqueIndex as pgUniqueIndex } from 'drizzle-orm/pg-core'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { defineSeed, matchSeedRows } from '../../../src/runtime/seed'
import type { SeedDatabase, SeedDefinition } from '../../../src/runtime/seed'

// A small schema in both dialects: users (integer ids), teams (text ids, a unique slug), team members (a composite
// key, found through cleanup.match) and reminders (app-made rows hanging off seed members, cleanup.also).
export const sqliteSchema = {
  users: sqliteTable('users', {
    id: integer().primaryKey({ autoIncrement: true }),
    email: text().notNull().unique(),
    name: text().notNull(),
    phone: text(),
    password: text(),
    verified: integer({ mode: 'boolean' }).notNull().default(false),
    createdAt: integer({ mode: 'timestamp' }).notNull(),
    lastSeenMs: integer(),
    searchText: text().notNull().default(''),
  }),
  teams: sqliteTable('teams', {
    id: text().primaryKey(),
    slug: text().notNull(),
    name: text({ mode: 'json' }).notNull(),
    kind: text().notNull().default('bar'),
  }, table => [uniqueIndex('teams_slug_unique').on(table.slug)]),
  teamMembers: sqliteTable('team_members', {
    teamId: text().notNull(),
    userId: integer().notNull(),
    role: text().notNull(),
  }, table => [primaryKey({ columns: [table.teamId, table.userId] })]),
  reminders: sqliteTable('reminders', {
    id: integer().primaryKey({ autoIncrement: true }),
    teamId: text().notNull(),
    note: text().notNull(),
  }),
}

export const pgSchema = {
  users: pgTable('users', {
    id: serial().primaryKey(),
    email: pgText().notNull().unique(),
    name: pgText().notNull(),
    phone: pgText(),
    password: pgText(),
    verified: boolean().notNull().default(false),
    createdAt: timestamp({ withTimezone: true }).notNull(),
    lastSeenMs: bigint({ mode: 'number' }),
    searchText: pgText().notNull().default(''),
  }),
  teams: pgTable('teams', {
    id: pgText().primaryKey(),
    slug: pgText().notNull(),
    name: pgText().notNull(),
    kind: pgText().notNull().default('bar'),
  }, table => [pgUniqueIndex('teams_slug_unique').on(table.slug)]),
  teamMembers: pgTable('team_members', {
    teamId: pgText().notNull(),
    userId: pgInteger().notNull(),
    role: pgText().notNull(),
  }, table => [pgPrimaryKey({ columns: [table.teamId, table.userId] })]),
  reminders: pgTable('reminders', {
    id: serial().primaryKey(),
    teamId: pgText().notNull(),
    note: pgText().notNull(),
  }),
}

type Schema = typeof sqliteSchema | typeof pgSchema
// The seeds only use what both dialects share.
type AnySchema = typeof sqliteSchema

/** users → teams → members, plus a seed with a missing dependency. */
export function makeSeeds(schema: Schema): SeedDefinition[] {
  const s = schema as AnySchema
  const users = defineSeed({
    name: 'users',
    tables: [s.users],
    settings: z.object({ filler: z.object({ small: z.number(), demo: z.number() }).default({ small: 6, demo: 20 }) }),
    plan(ctx, settings) {
      for (const persona of ctx.config.personas ?? []) {
        const email = ctx.email(persona.key)
        ctx.row(s.users, { id: ctx.userId(), email, name: persona.name ?? persona.key, createdAt: ctx.at('-30d'), lastSeenMs: ctx.at('-1d') })
        ctx.login(persona.key, email)
      }
      for (let index = 0; index < ctx.count(settings.filler); index++) {
        const name = ctx.faker.da.person.fullName()
        ctx.row(s.users, {
          id: ctx.userId(),
          email: ctx.email(name),
          name,
          phone: ctx.config.phone ? ctx.phone() : null,
          createdAt: ctx.at(-ctx.rng.int(1, 300)),
        })
      }
    },
  })
  const auth = defineSeed({
    name: 'auth',
    dependsOn: ['users'],
    tables: [],
    plan(ctx) {
      // Fills an extension column on another seed's rows.
      ctx.decorate(s.users, () => ({ password: ctx.isWriting('users') ? 'hash' : 'placeholder', verified: true }))
    },
  })
  const teams = defineSeed({
    name: 'teams',
    dependsOn: ['users', 'missing-optional'],
    optional: ['missing-optional'],
    tables: [s.teams, s.teamMembers],
    cleanup: {
      match: [matchSeedRows(s.teamMembers, (t, seed) => seed.marked(t.teamId))],
      also: [matchSeedRows(s.reminders, (t, seed) => seed.marked(t.teamId))],
    },
    plan(ctx) {
      for (const [index, name] of ['Bar North', 'Bar South', 'Runners'].entries()) {
        const team = ctx.row(s.teams, { id: ctx.id('team'), slug: `demo-team-${index + 1}`, name: ctx.t({ da: `${name} (da)`, en: name }) })
        for (const user of ctx.rng.pickMany(ctx.refs(s.users).all(), 3)) {
          ctx.row(s.teamMembers, { teamId: team.id!, userId: user.id!, role: ctx.rng.weighted({ member: 3, lead: 1 }) })
        }
      }
    },
  })
  const orphan = defineSeed({
    name: 'orphan',
    dependsOn: ['not-installed'],
    tables: [],
    plan() {
      throw new Error('never planned')
    },
  })
  return [teams, orphan, auth, users] as SeedDefinition[]
}

export const config = {
  locales: ['da', 'en'],
  personas: [{ key: 'admin', name: 'Demo Admin', roles: ['admin'] }, { key: 'crew' }],
  phone: { prefix: '+45', undialable: '0', pattern: /^(\+?[\d\s().-]{3,40})?$/ },
}

export const SQLITE_DDL = `
create table users (id integer primary key autoincrement, email text not null unique, name text not null, phone text, password text, verified integer not null default 0, created_at integer not null, last_seen_ms integer, search_text text not null default '');
create table teams (id text primary key, slug text not null, name text not null, kind text not null default 'bar');
create unique index teams_slug_unique on teams (slug);
create table team_members (team_id text not null, user_id integer not null, role text not null, primary key (team_id, user_id));
create table reminders (id integer primary key autoincrement, team_id text not null, note text not null);
`

export const PG_DDL = `
create table users (id serial primary key, email text not null unique, name text not null, phone text, password text, verified boolean not null default false, created_at timestamptz not null, last_seen_ms bigint, search_text text not null default '');
create table teams (id text primary key, slug text not null, name text not null, kind text not null default 'bar');
create unique index teams_slug_unique on teams (slug);
create table team_members (team_id text not null, user_id integer not null, role text not null, primary key (team_id, user_id));
create table reminders (id serial primary key, team_id text not null, note text not null);
`

/** A real sqlite database (node:sqlite) behind drizzle (snake_case, like the website), recording every statement. */
export function openSqlite() {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(SQLITE_DDL)
  const stats = { maxParams: 0, statements: [] as string[] }
  const db = drizzle(async (query, params, method) => {
    stats.maxParams = Math.max(stats.maxParams, params.length)
    stats.statements.push(query)
    const statement = sqlite.prepare(query)
    if (method === 'run') {
      statement.run(...params as never[])
      return { rows: [] }
    }
    statement.setReturnArrays(true)
    const rows = statement.all(...params as never[]) as unknown as unknown[][]
    return { rows: method === 'get' ? rows[0] as unknown as unknown[] : rows }
  }, undefined, { casing: 'snake_case' })
  return { sqlite, db: db as unknown as SeedDatabase, drizzleDb: db, stats }
}

/** Every row of every table, for comparing two databases. */
export function dumpSqlite(sqlite: DatabaseSync) {
  return Object.fromEntries(['users', 'teams', 'team_members', 'reminders'].map(table => [
    table,
    sqlite.prepare(`select * from ${table} order by 1, 2`).all(),
  ]))
}

export { eq }
