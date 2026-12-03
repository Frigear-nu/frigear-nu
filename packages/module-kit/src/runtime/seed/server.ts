// `@frigear-nu/module-kit/seed/server`: the seed's server API inside Nitro, for the `db:seed` tasks and an admin route.
// It reads the seeds registered with `registerSeed` (`#seeds`), which exist only in dev and seed-enabled preview builds.
import type { H3Event } from 'h3'
import { getTableName } from 'drizzle-orm'
import { useRuntimeConfig } from 'nitropack/runtime'
import { db } from '@nuxthub/db'
import { config as appConfig, searchIndexes, seeds } from '#seeds'
import { apiError } from '../server/errors'
import { reindexSearchIndex } from '../server/search-index'
import type { SearchIndexDatabase, SearchIndexDefinition, SearchReindexResult } from '../server/search-index'
import { createSeedPlan, parseSeedNow, startOfUtcDay } from './plan'
import type { SeedLogin, SeedPlan } from './plan'
import { resolveSeeds } from './resolve'
import type { SkippedSeed } from './resolve'
import { validateSeedPlan } from './validate'
import { removeSeedRows, seedStepStatus, writeSeedStep } from './write'
import type { SeedDatabase, SeedRemoveResult, SeedStepResult, SeedStepState } from './write'
import { seedTargetRefusal } from './guards'
import type { SeedDatabaseTarget } from './guards'
import type { SeedSize } from './types'

/** The last step of every run: recompute the search columns the seed left empty. */
export const SEED_REINDEX_STEP = 'reindex'

/** The options every step of one run must share: the same seed number, size and `now` give the same rows. */
export interface SeedRunOptions {
  /** Default 1. */
  seed?: number
  /** Default: the app's seed config, else `small`. */
  size?: SeedSize
  /** A `Date` or ISO date. Default: today at 00:00 UTC. Pass the same value to every step. */
  now?: Date | string
}

/** One step of a seed run, in order. */
export interface SeedStepInfo {
  /** A seed name, or `reindex`. */
  name: string
  kind: 'module' | 'reindex'
  dependsOn: string[]
  /** The tables the step writes (SQL names). */
  tables: string[]
}

/** What one step did; `logins` lists the persona emails (never the password). */
export interface SeedRunStepResult {
  step: string
  seed: number
  size: SeedSize
  now: string
  tables: SeedStepResult['tables']
  reindex?: SearchReindexResult[]
  logins: Array<Pick<SeedLogin, 'key' | 'email'>>
}

/** `seedStatus()`: whether the seed may run here, and which steps are written. */
export interface SeedStatus {
  allowed: boolean
  /** Why not, when not allowed. */
  reason?: string
  seed: number
  size: SeedSize
  now: string
  skipped: SkippedSeed[]
  steps: Array<SeedStepInfo & { state: SeedStepState | 'unknown', planned: number, present: number }>
  logins: Array<Pick<SeedLogin, 'key' | 'email'>>
}

const database = () => db as unknown as SeedDatabase
const log = (message: string) => console.info(message)

/** The site config's `indexable` (nuxt-site-config), from the request or the build's config stack. */
function siteIndexable(event: H3Event | undefined, runtimeConfig: Record<string, unknown>): boolean | undefined {
  const context = event?.context as { siteConfig?: { get?: () => { indexable?: unknown } } } | undefined
  const fromRequest = context?.siteConfig?.get?.()?.indexable
  if (typeof fromRequest === 'boolean') return fromRequest
  const stack = (runtimeConfig['nuxt-site-config'] as { stack?: Array<{ indexable?: unknown }> } | undefined)?.stack ?? []
  let indexable: boolean | undefined
  for (const layer of stack) {
    if (typeof layer?.indexable === 'boolean') indexable = layer.indexable
  }
  return indexable
}

/** Why the seed may not run here, or `undefined` (see `seedTargetRefusal`). */
export function seedRefusal(event?: H3Event): string | undefined {
  const runtimeConfig = (event ? useRuntimeConfig(event) : useRuntimeConfig()) as Record<string, unknown>
  return seedTargetRefusal({
    dev: !!import.meta.dev,
    database: (runtimeConfig.hub as { db?: SeedDatabaseTarget } | undefined)?.db,
    previewDeployment: runtimeConfig.previewDeployment,
    indexable: siteIndexable(event, runtimeConfig),
  })
}

/** Throws a 403 `seed_refused` unless the seed may run here: a local dev database, or a non-indexable preview. */
export function assertSeedAllowed(event?: H3Event): void {
  const reason = seedRefusal(event)
  if (reason) throw apiError(403, 'seed_refused', `Seeding is not allowed here: ${reason}`)
}

const planFor = async (options: SeedRunOptions, writing?: string): Promise<SeedPlan> => {
  const plan = await createSeedPlan({ seeds, config: appConfig, seed: options.seed, size: options.size, now: options.now, writing, log })
  await validateSeedPlan(plan)
  return plan
}

const loginsOf = (plan: SeedPlan) => plan.logins.map(({ key, email }) => ({ key, email }))

/** The steps of a run, in order: one per installed seed, then `reindex`. Reads no database. */
export function listSeedSteps(_event?: H3Event): SeedStepInfo[] {
  const { ordered } = resolveSeeds(seeds)
  return [
    ...ordered.map(definition => ({
      name: definition.name,
      kind: 'module' as const,
      dependsOn: [...definition.dependsOn ?? []],
      tables: definition.tables.map(table => getTableName(table)),
    })),
    { name: SEED_REINDEX_STEP, kind: 'reindex', dependsOn: [], tables: searchIndexes.map(({ index }: { index: SearchIndexDefinition }) => getTableName(index.table)) },
  ]
}

/**
 * Runs one step: re-plans every seed from `options`, then writes only the rows of `step` (rows already there are
 * skipped, so a failed step can be run again), or, for `reindex`, recomputes every registered search index. Call the
 * steps of `listSeedSteps()` in order, with the same options. Refuses (403 `seed_refused`) outside a local dev
 * database or a non-indexable preview.
 */
export async function runSeedStep(event: H3Event | undefined, step: string, options: SeedRunOptions = {}): Promise<SeedRunStepResult> {
  assertSeedAllowed(event)
  const plan = await planFor(options, step === SEED_REINDEX_STEP ? '' : step)
  const base = { step, seed: plan.seed, size: plan.size, now: plan.now.toISOString(), logins: loginsOf(plan) }

  if (step === SEED_REINDEX_STEP) {
    const reindex: SearchReindexResult[] = []
    for (const { index } of searchIndexes) reindex.push(await reindexSearchIndex(db as unknown as SearchIndexDatabase, index))
    return { ...base, tables: [], reindex }
  }
  if (!plan.order.includes(step)) throw apiError(404, 'seed_step_not_found', `There is no seed step "${step}".`)
  const result = await writeSeedStep(database(), plan, step)
  for (const table of result.tables) log(`[db:seed] ${step}: ${table.table} +${table.inserted} (${table.existing} already there)`)
  return { ...base, tables: result.tables }
}

/**
 * Removes the demo data: every seed's rows (or only `options.step`'s), last seed first, found by their markers. Rows
 * the app made stay, except those a seed lists in `cleanup.also`.
 */
export async function removeSeed(event?: H3Event, options: { step?: string } = {}): Promise<SeedRemoveResult[]> {
  assertSeedAllowed(event)
  const { ordered } = resolveSeeds(seeds)
  const results = await removeSeedRows(database(), ordered, options)
  for (const result of results) if (result.deleted) log(`[db:seed:reset] ${result.table}: -${result.deleted}`)
  return results
}

/** Whether the seed may run here and which steps are already written. Never throws for a refused target. */
export async function seedStatus(event?: H3Event, options: SeedRunOptions = {}): Promise<SeedStatus> {
  const reason = seedRefusal(event)
  const steps = listSeedSteps(event)
  const now = parseSeedNow(options.now ?? startOfUtcDay())
  if (reason) {
    return {
      allowed: false,
      reason,
      seed: options.seed ?? 1,
      size: options.size ?? appConfig?.size ?? 'small',
      now: now.toISOString(),
      skipped: resolveSeeds(seeds).skipped,
      steps: steps.map(step => ({ ...step, state: 'unknown', planned: 0, present: 0 })),
      logins: [],
    }
  }
  // No step is written, so `ctx.isWriting()` is false everywhere: the status skips costly work (auth's password hash)
  // and needs no seed password. It counts rows by their markers only.
  const plan = await planFor({ ...options, now }, '')
  const statuses = new Map((await seedStepStatus(database(), plan)).map(status => [status.step, status]))
  return {
    allowed: true,
    seed: plan.seed,
    size: plan.size,
    now: plan.now.toISOString(),
    skipped: plan.skipped,
    steps: steps.map((step) => {
      const status = statuses.get(step.name)
      const planned = status?.tables.reduce((sum, table) => sum + table.planned, 0) ?? 0
      const present = status?.tables.reduce((sum, table) => sum + table.present, 0) ?? 0
      return { ...step, state: step.kind === 'reindex' ? 'unknown' : status?.state ?? 'done', planned, present }
    }),
    logins: loginsOf(plan),
  }
}
