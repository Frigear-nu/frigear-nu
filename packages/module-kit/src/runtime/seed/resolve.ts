import type { SeedDefinition } from './types'

/** A seed left out of the run, and why. */
export interface SkippedSeed {
  name: string
  reason: string
}

export interface ResolvedSeeds {
  /** The seeds to run, dependencies first. Seeds that are ready together run in name order, so the order is stable. */
  ordered: SeedDefinition[]
  /** Seeds whose hard dependencies are not installed. */
  skipped: SkippedSeed[]
}

const PREFIX = '[@frigear-nu/module-kit] seed:'
const NAME = /^[a-z][\w-]*$/i

/**
 * Sorts seed definitions so every seed runs after the seeds it depends on. A seed whose hard dependency (in
 * `dependsOn` and not in `optional`) is missing is skipped, with its dependents; a missing optional dependency is
 * ignored. Throws on a duplicate name or a dependency cycle.
 */
export function resolveSeeds(definitions: readonly SeedDefinition[], options: { log?: (message: string) => void } = {}): ResolvedSeeds {
  const byName = new Map<string, SeedDefinition>()
  for (const definition of definitions) {
    if (!definition || typeof definition.plan !== 'function') throw new Error(`${PREFIX} a registered seed file has no defineSeed() default export.`)
    if (!NAME.test(definition.name ?? '')) throw new Error(`${PREFIX} invalid seed name ${JSON.stringify(definition.name)}.`)
    if (byName.has(definition.name)) throw new Error(`${PREFIX} two seeds are named "${definition.name}".`)
    byName.set(definition.name, definition)
  }

  const hardDeps = (definition: SeedDefinition) => (definition.dependsOn ?? []).filter(dep => !(definition.optional ?? []).includes(dep))

  // Drop seeds with a missing hard dependency until nothing changes (a dropped seed drops its dependents too).
  const skipped: SkippedSeed[] = []
  const available = new Map(byName)
  for (let changed = true; changed;) {
    changed = false
    for (const definition of [...available.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      const missing = hardDeps(definition).filter(dep => !available.has(dep))
      if (!missing.length) continue
      available.delete(definition.name)
      const reason = `needs ${missing.join(', ')}, which ${missing.length > 1 ? 'are' : 'is'} not installed`
      skipped.push({ name: definition.name, reason })
      options.log?.(`[seed] skipping "${definition.name}": ${reason}.`)
      changed = true
    }
  }

  // Kahn's algorithm over the dependencies that are present, ready seeds in name order.
  const deps = new Map<string, Set<string>>()
  for (const definition of available.values()) {
    deps.set(definition.name, new Set((definition.dependsOn ?? []).filter(dep => available.has(dep) && dep !== definition.name)))
  }
  const ordered: SeedDefinition[] = []
  const done = new Set<string>()
  while (done.size < available.size) {
    const ready = [...deps.entries()]
      .filter(([name, needs]) => !done.has(name) && [...needs].every(dep => done.has(dep)))
      .map(([name]) => name)
      .sort((a, b) => a.localeCompare(b))
    if (!ready.length) {
      const stuck = [...deps.keys()].filter(name => !done.has(name)).sort()
      throw new Error(`${PREFIX} dependency cycle between ${stuck.join(', ')}.`)
    }
    for (const name of ready) {
      done.add(name)
      ordered.push(available.get(name)!)
    }
  }
  return { ordered, skipped }
}
