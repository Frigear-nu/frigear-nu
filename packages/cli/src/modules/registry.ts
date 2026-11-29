import { REGISTRY } from '../upgrade/registry.ts'

/** The npm keyword a package carries to show up in `module list`, first-party or third-party. */
export const MODULE_KEYWORD = 'frigear-module'

export const FIRST_PARTY_SCOPE = '@frigear-nu'

/** Packages in the `@frigear-nu` scope that are not Nuxt modules an app installs. */
export const NOT_MODULES = new Set([
  '@frigear-nu/cli',
  '@frigear-nu/eslint-config',
  '@frigear-nu/module-kit',
  '@frigear-nu/base',
  'create-frigear-app',
])

/** `forms` → `@frigear-nu/forms`; scoped names and paths are kept. */
export const resolveModuleName = (name: string) => name.includes('/') ? name : `${FIRST_PARTY_SCOPE}/${name}`

/** `@frigear-nu/forms` → `forms`; other names are kept. */
export const shortModuleName = (name: string) =>
  name.startsWith(`${FIRST_PARTY_SCOPE}/`) ? name.slice(FIRST_PARTY_SCOPE.length + 1) : name

export const isFirstParty = (name: string) => name.startsWith(`${FIRST_PARTY_SCOPE}/`)

/** Whether a dependency name looks like a Frigear module (first-party, not a tool), or is one of `known`. */
export const isModuleName = (name: string, known: Iterable<string> = []) =>
  (isFirstParty(name) && !NOT_MODULES.has(name)) || new Set(known).has(name)

const repositoryUrl = (repository: ModuleManifest['repository']) => {
  const url = typeof repository === 'string' ? repository : repository?.url
  return url?.replace(/^git\+/, '').replace(/\.git$/, '')
}

export interface ModuleSummary {
  name: string
  version: string
  description?: string
  firstParty: boolean
  homepage?: string
  repository?: string
}

interface SearchPackage {
  name: string
  version: string
  description?: string
  keywords?: string[]
  links?: { homepage?: string, repository?: string }
}

const getJson = async <T>(path: string): Promise<T | undefined> => {
  const response = await fetch(`${REGISTRY}${path}`)
  if (response.status === 404) return undefined
  if (!response.ok) throw new Error(`npm registry answered ${response.status} for ${path}`)
  return await response.json() as T
}

const search = async (text: string) =>
  ((await getJson<{ objects?: { package: SearchPackage }[] }>(`/-/v1/search?size=250&text=${encodeURIComponent(text)}`))
    ?.objects ?? []).map(object => object.package)

/** The latest published manifest of `name` (the small `/<name>/latest` document), or `undefined` when unpublished. */
export const latestManifest = (name: string) => getJson<ModuleManifest & { deprecated?: string }>(`/${name.replace('/', '%2f')}/latest`)

/**
 * Package names of the `@frigear-nu` npm organisation. The organisation listing is complete, unlike the search index,
 * which can miss packages for weeks. Registries without it (mirrors) fall back to a scope search.
 */
const firstPartyNames = async () => {
  const listing = await getJson<Record<string, string>>(`/-/org/${FIRST_PARTY_SCOPE.slice(1)}/package`).catch(() => undefined)
  const names = listing ? Object.keys(listing) : (await search(`scope:${FIRST_PARTY_SCOPE}`)).map(pkg => pkg.name)
  return names.filter(name => isFirstParty(name) && !NOT_MODULES.has(name))
}

const summary = (manifest: ModuleManifest & { version: string }): ModuleSummary => ({
  name: manifest.name,
  version: manifest.version,
  description: manifest.description,
  firstParty: isFirstParty(manifest.name),
  homepage: manifest.homepage,
  repository: repositoryUrl(manifest.repository),
})

/**
 * Frigear modules on the npm registry: the `@frigear-nu` packages that are modules (not deprecated, not in
 * {@link NOT_MODULES}), plus third-party packages with the `frigear-module` keyword. First-party first, then by name.
 * `text` filters on name and description.
 */
export const searchModules = async (text?: string): Promise<ModuleSummary[]> => {
  const [names, byKeyword] = await Promise.all([firstPartyNames(), search(`keywords:${MODULE_KEYWORD}`)])
  const firstParty = await Promise.all(names.map(name => latestManifest(name).catch(() => undefined)))
  const modules = new Map<string, ModuleSummary>()
  for (const manifest of firstParty) {
    if (manifest?.version && !manifest.deprecated) modules.set(manifest.name, summary({ ...manifest, version: manifest.version }))
  }
  for (const pkg of byKeyword) {
    if (isFirstParty(pkg.name) || modules.has(pkg.name) || !pkg.keywords?.includes(MODULE_KEYWORD)) continue
    modules.set(pkg.name, {
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      firstParty: false,
      homepage: pkg.links?.homepage,
      repository: pkg.links?.repository,
    })
  }
  const needle = text?.trim().toLowerCase()
  return [...modules.values()]
    .filter(mod => !needle || `${mod.name} ${mod.description ?? ''}`.toLowerCase().includes(needle))
    .sort((a, b) => Number(b.firstParty) - Number(a.firstParty) || a.name.localeCompare(b.name))
}

export interface ModuleManifest {
  name: string
  version?: string
  description?: string
  homepage?: string
  license?: string
  repository?: string | { url?: string, directory?: string }
  exports?: unknown
  keywords?: string[]
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
}

/**
 * What goes into `modules` in `nuxt.config` for a package. Like Nuxt modules in the wild, the module can live at the
 * package root or at a subpath: `./module`, then `./nuxt`, then the package itself.
 */
export const moduleEntry = (manifest: Pick<ModuleManifest, 'name' | 'exports'>) => {
  const exports = manifest.exports
  if (exports && typeof exports === 'object' && !Array.isArray(exports)) {
    for (const subpath of ['module', 'nuxt']) {
      if (`./${subpath}` in exports) return `${manifest.name}/${subpath}`
    }
  }
  return manifest.name
}

export interface ModuleInfo extends ModuleManifest {
  version: string
  /** The `modules` entry for `nuxt.config`. */
  entry: string
  deprecated?: string
  repositoryUrl?: string
}

/** The latest published version of `name`, or `undefined` when the registry does not have it. */
export const fetchModuleInfo = async (name: string): Promise<ModuleInfo | undefined> => {
  const manifest = await latestManifest(name)
  if (!manifest?.version) return undefined
  return {
    ...manifest,
    name: manifest.name,
    version: manifest.version,
    entry: moduleEntry(manifest),
    repositoryUrl: repositoryUrl(manifest.repository),
  }
}

/**
 * Looks up a module by short or full name: `users` is `@frigear-nu/users`, and when that is not published, the
 * unscoped package `users` (a third-party module).
 */
export const findModule = async (input: string) => {
  const name = resolveModuleName(input)
  const info = await fetchModuleInfo(name)
  if (info || input.includes('/')) return info
  return fetchModuleInfo(input)
}
