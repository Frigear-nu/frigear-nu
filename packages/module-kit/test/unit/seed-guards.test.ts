import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isLocalDatabase, isReservedEmail, seedTargetRefusal } from '../../src/runtime/seed/guards'
import { resolveSeedEnabled, seedsTemplate } from '../../src/runtime/utils/seed'

describe('seed registration guard', () => {
  const preview = { NUXT_SEED_ENABLED: '1', PR_NUMBER: '42', NUXT_HUB_CLOUDFLARE_DATABASE_ID: 'preview-db' }

  it('is on in development and off in a build without NUXT_SEED_ENABLED', () => {
    expect(resolveSeedEnabled({ dev: true, env: {} })).toBe(true)
    expect(resolveSeedEnabled({ dev: false, env: {} })).toBe(false)
    expect(resolveSeedEnabled({ dev: false, env: { NUXT_SEED_ENABLED: '0', PR_NUMBER: '1' } })).toBe(false)
    expect(resolveSeedEnabled({ dev: false, env: { PR_NUMBER: '42', NUXT_HUB_CLOUDFLARE_DATABASE_ID: 'x' } })).toBe(false)
  })

  it('is on in a preview build with its own database', () => {
    expect(resolveSeedEnabled({ dev: false, env: preview })).toBe(true)
    expect(resolveSeedEnabled({ dev: false, env: { ...preview, NUXT_SEED_FORBIDDEN_DATABASE_IDS: 'prod-db, other' } })).toBe(true)
  })

  it('fails the build when enabled without PR_NUMBER, without a database id, or for a forbidden database', () => {
    expect(() => resolveSeedEnabled({ dev: false, env: { ...preview, PR_NUMBER: '' } })).toThrow('without PR_NUMBER')
    expect(() => resolveSeedEnabled({ dev: false, env: { ...preview, NUXT_HUB_CLOUDFLARE_DATABASE_ID: undefined } })).toThrow('without NUXT_HUB_CLOUDFLARE_DATABASE_ID')
    expect(() => resolveSeedEnabled({ dev: false, env: { ...preview, NUXT_HUB_CLOUDFLARE_DATABASE_ID: 'prod-db', NUXT_SEED_FORBIDDEN_DATABASE_IDS: 'x,prod-db' } })).toThrow('forbidden database')
    expect(() => resolveSeedEnabled({ dev: false, env: { ...preview, NUXT_SEED_FORBIDDEN_DATABASE_IDS: 'prod-db' }, databaseIds: ['prod-db'] })).toThrow('forbidden database')
    expect(() => resolveSeedEnabled({ dev: false, env: { ...preview, NUXT_SEED_ENABLED: 'yes' } })).toThrow('must be 1')
  })

  it('generates the #seeds registry', () => {
    const source = seedsTemplate(['/a/seed.ts', '/b/seed.ts'], '/app/server/seed.config.ts', [{ name: 'users', handler: '/u/search-index.ts' }])
    expect(source).toContain('import seed0 from "/a/seed.ts"')
    expect(source).toContain('import seedConfig from "/app/server/seed.config.ts"')
    expect(source).toContain('export const seeds = [seed0, seed1]')
    expect(source).toContain('{ name: "users", index: index0 }')
    expect(seedsTemplate([], undefined, [])).toContain('const seedConfig = undefined')
  })
})

describe('seed runtime guard', () => {
  it('knows local databases', () => {
    expect(isLocalDatabase({ driver: 'libsql', connection: { url: 'file:/app/.data/db/sqlite.db' } })).toBe(true)
    expect(isLocalDatabase({ driver: 'libsql', connection: { url: 'libsql://prod.turso.io' } })).toBe(false)
    expect(isLocalDatabase({ driver: 'pglite', connection: { dataDir: '.data/db/pglite' } })).toBe(true)
    expect(isLocalDatabase({ driver: 'postgres-js', connection: { url: 'postgres://u:p@localhost:5432/app' } })).toBe(true)
    expect(isLocalDatabase({ driver: 'postgres-js', connection: { url: 'postgres://u:p@127.0.0.1/app' } })).toBe(true)
    expect(isLocalDatabase({ driver: 'postgres-js', connection: { url: 'postgres://u:p@db.app.localhost/app' } })).toBe(true)
    expect(isLocalDatabase({ driver: 'postgres-js', connection: { url: 'postgres://u:p@db.example.com/app' } })).toBe(false)
    expect(isLocalDatabase({ driver: 'd1' })).toBe(false)
    expect(isLocalDatabase(undefined)).toBe(false)
  })

  it('allows a local dev database or a non-indexable preview, nothing else', () => {
    const local = { driver: 'libsql', connection: { url: 'file:db.sqlite' } }
    expect(seedTargetRefusal({ dev: true, database: local })).toBeUndefined()
    expect(seedTargetRefusal({ dev: true, database: { driver: 'd1' } })).toContain('not on a local database')
    expect(seedTargetRefusal({ dev: false, database: { driver: 'd1' }, previewDeployment: true, indexable: false })).toBeUndefined()
    expect(seedTargetRefusal({ dev: false, database: { driver: 'd1' }, previewDeployment: false, indexable: false })).toContain('not a preview deployment')
    expect(seedTargetRefusal({ dev: false, database: { driver: 'd1' }, previewDeployment: 'true', indexable: false })).toContain('not a preview deployment')
    expect(seedTargetRefusal({ dev: false, database: { driver: 'd1' }, previewDeployment: true, indexable: true })).toContain('indexable')
    expect(seedTargetRefusal({ dev: false, database: { driver: 'd1' }, previewDeployment: true })).toContain('indexable')
    // A production build on a local database is still refused.
    expect(seedTargetRefusal({ dev: false, database: local })).toContain('not a preview deployment')
  })

  it('accepts only reserved email domains', () => {
    for (const email of ['a@example.test', 'a@foo.test', 'a@x.example', 'a@x.invalid', 'a@example.com', 'a@example.org']) expect(isReservedEmail(email)).toBe(true)
    for (const email of ['a@gmail.com', 'a@example.dk', 'a@test.com', 'a@notexample.com', 'nope']) expect(isReservedEmail(email)).toBe(false)
  })
})

describe('seed code stays out of other entry points', () => {
  const runtime = join(__dirname, '../../src/runtime')
  const files = (dir: string): string[] => readdirSync(join(runtime, dir), { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile() && /\.ts$/.test(entry.name))
    .map(entry => join(entry.parentPath, entry.name))

  it('only seed files import faker, and utils/server never import the seed engine', () => {
    for (const file of [...files('utils'), ...files('server'), ...files('composables')]) {
      const source = readFileSync(file, 'utf8')
      expect(source, file).not.toContain('@faker-js/faker')
      expect(source, file).not.toMatch(/from '\.\.\/seed(\/(?!types)[\w-]+)?'/)
    }
  })
})
