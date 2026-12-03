import { existsSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { addTypeTemplate, createResolver } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { defineVirtualRegistry } from './registry'
import { bundleServerDependencies } from './server'
import { isClientOnlyApp } from './client-only'
import { getSearchIndexes, searchIndexesTemplate } from './search-index'
import type { SearchIndexRegistration } from './search-index'

declare module '@nuxt/schema' {
  interface NuxtOptions {
    /** Seed files registered through `registerSeed`, in registration order. */
    _seeds?: string[]
  }
}

const PREFIX = '[@frigear-nu/module-kit] seed:'
const CONFIG_FILES = ['seed.config.ts', 'seed.config.mts', 'seed.config.js', 'seed.config.mjs']

/** The environment `isSeedEnabled` reads. */
export interface SeedEnvironment {
  /** `1` turns seeding on in a build (a preview build). */
  NUXT_SEED_ENABLED?: string
  /** Set by the deploy workflow for preview builds only. */
  PR_NUMBER?: string
  /** The D1 database the build deploys against. */
  NUXT_HUB_CLOUDFLARE_DATABASE_ID?: string
  /** Comma separated database ids seeding must never target; the deploy workflow passes production's from its secrets. */
  NUXT_SEED_FORBIDDEN_DATABASE_IDS?: string
  [key: string]: string | undefined
}

/**
 * Whether a build gets the seed (pure; see {@link isSeedEnabled}). On in development. In a build, only with
 * `NUXT_SEED_ENABLED=1`, and then it throws (failing the build) unless `PR_NUMBER` is set and the database id is set
 * and not in `NUXT_SEED_FORBIDDEN_DATABASE_IDS`. `databaseIds` are other ids the build is configured with
 * (`hub.db.connection.databaseId`), checked against the same list.
 */
export function resolveSeedEnabled(input: { dev: boolean, env: SeedEnvironment, databaseIds?: Array<string | undefined> }): boolean {
  if (input.dev) return true
  const flag = input.env.NUXT_SEED_ENABLED?.trim()
  if (!flag || flag === '0' || flag === 'false') return false
  if (flag !== '1') throw new Error(`${PREFIX} NUXT_SEED_ENABLED must be 1 (got ${JSON.stringify(flag)}).`)
  if (!input.env.PR_NUMBER?.trim()) {
    throw new Error(`${PREFIX} NUXT_SEED_ENABLED is set without PR_NUMBER: seeding is for preview builds only.`)
  }
  const databaseId = input.env.NUXT_HUB_CLOUDFLARE_DATABASE_ID?.trim()
  if (!databaseId) {
    throw new Error(`${PREFIX} NUXT_SEED_ENABLED is set without NUXT_HUB_CLOUDFLARE_DATABASE_ID: a preview build needs its own database.`)
  }
  const forbidden = (input.env.NUXT_SEED_FORBIDDEN_DATABASE_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean)
  for (const id of [databaseId, ...input.databaseIds ?? []]) {
    if (id && forbidden.includes(id.trim())) {
      throw new Error(`${PREFIX} NUXT_SEED_ENABLED is set for a forbidden database (NUXT_SEED_FORBIDDEN_DATABASE_IDS).`)
    }
  }
  return true
}

/**
 * Whether this build gets the seed: in development, or a preview build with `NUXT_SEED_ENABLED=1` (see
 * {@link resolveSeedEnabled}, which throws for a misconfigured build). Modules register seed-only things (a
 * permission, an admin card) behind it. Never in a client-only app.
 */
export function isSeedEnabled(nuxt: Nuxt): boolean {
  if (isClientOnlyApp(nuxt)) return false
  const hub = (nuxt.options as { hub?: { db?: unknown } }).hub
  const connection = hub?.db && typeof hub.db === 'object' ? (hub.db as { connection?: { databaseId?: unknown } }).connection : undefined
  const configured = typeof connection?.databaseId === 'string' ? connection.databaseId : undefined
  return resolveSeedEnabled({ dev: nuxt.options.dev, env: process.env as SeedEnvironment, databaseIds: [configured] })
}

/** The app's `server/seed.config.*`, if it has one. */
export function findSeedConfig(nuxt: Nuxt): string | undefined {
  for (const file of CONFIG_FILES) {
    const path = join(nuxt.options.serverDir, file)
    if (existsSync(path)) return path
  }
  return undefined
}

/** Source of `#seeds`: the seed definitions, the app's seed config and the search indexes to rebuild. */
export function seedsTemplate(handlers: string[], configPath: string | undefined, indexes: SearchIndexRegistration[]): string {
  return [
    ...handlers.map((handler, index) => `import seed${index} from ${JSON.stringify(handler)}`),
    configPath ? `import seedConfig from ${JSON.stringify(configPath)}` : 'const seedConfig = undefined',
    searchIndexesTemplate(indexes).replace('export const indexes', 'const indexes'),
    `export const seeds = [${handlers.map((_, index) => `seed${index}`).join(', ')}]`,
    'export const config = seedConfig',
    'export const searchIndexes = indexes',
    '',
  ].join('\n')
}

/** The registered seed files. */
export function getSeeds(nuxt: Nuxt): string[] {
  return [...nuxt.options._seeds ?? []]
}

/**
 * Registers a module's seed file (its default export is a `defineSeed()` from `@frigear-nu/module-kit/seed`). Call
 * it from your module's `setup()`:
 *
 * ```ts
 * registerSeed(nuxt, resolver.resolve('./runtime/server/seed'))
 * ```
 *
 * It registers nothing unless {@link isSeedEnabled}: a production build never contains seed code. The first call adds
 * the `#seeds` registry and the Nitro tasks `db:seed` and `db:seed:reset`.
 */
export function registerSeed(nuxt: Nuxt, handler: string): void {
  if (!handler || typeof handler !== 'string') throw new Error(`${PREFIX} registerSeed needs the path of a seed file.`)
  if (!isSeedEnabled(nuxt)) return

  const first = !nuxt.options._seeds
  const registrations = nuxt.options._seeds ||= []
  const path = isAbsolute(handler) ? handler : resolve(nuxt.options.rootDir, handler)
  if (!registrations.includes(path)) registrations.push(path)
  if (first) defineSeedRegistry(nuxt)
}

function defineSeedRegistry(nuxt: Nuxt): void {
  const resolver = createResolver(import.meta.url)
  const runtime = resolver.resolve('..')

  defineVirtualRegistry(nuxt, {
    filename: '#seeds',
    target: 'server',
    collect: () => ({ handlers: getSeeds(nuxt), config: findSeedConfig(nuxt), indexes: getSearchIndexes(nuxt) }),
    contents: ({ handlers, config, indexes }) => seedsTemplate(handlers, config, indexes),
  })

  addTypeTemplate({
    filename: 'types/seeds.d.ts',
    getContents: () => `declare module '#seeds' {
  export const seeds: Array<import('@frigear-nu/module-kit/seed').SeedDefinition>
  export const config: import('@frigear-nu/module-kit/seed').SeedConfig | undefined
  export const searchIndexes: Array<{ name: string, index: import('@frigear-nu/module-kit/server').SearchIndexDefinition }>
}
export {}
`,
  }, { nitro: true, nuxt: true })

  nuxt.hook('nitro:config', (config) => {
    config.experimental ||= {}
    config.experimental.tasks = true
    config.tasks ||= {}
    config.tasks['db:seed'] = {
      handler: resolver.resolve('../seed/tasks/seed'),
      description: 'Write the generated demo data (dev and preview builds only).',
    }
    config.tasks['db:seed:reset'] = {
      handler: resolver.resolve('../seed/tasks/seed-reset'),
      description: 'Remove the generated demo data (dev and preview builds only).',
    }
    bundleServerDependencies(nuxt, config, [runtime])
  })
}
