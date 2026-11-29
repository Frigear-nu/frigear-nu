import { defineCommand } from 'citty'
import consola from 'consola'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { generateCode, parseModule } from 'magicast'
import { addNuxtModule, getDefaultExportOptions } from 'magicast/helpers'
import { defineCommandArgs } from '../utils/args.ts'
import { addDeps } from '../utils/install.ts'
import { fetchModuleInfo, isFirstParty, isModuleName, moduleEntry, resolveModuleName, searchModules, shortModuleName } from '../modules/registry.ts'
import { findWorkspaceRoot, listDirs, readPackage } from '../utils/workspace.ts'

export { resolveModuleName }

const NUXT_CONFIGS = ['nuxt.config.ts', 'nuxt.config.mts', 'nuxt.config.js', 'nuxt.config.mjs']

export const findNuxtConfig = (dir: string) => NUXT_CONFIGS.map(file => join(dir, file)).find(existsSync)

/**
 * The app to add the module to: `--app` (a path, or a folder under `apps/`), else `cwd` when it is a Nuxt app, else
 * the only Nuxt app under the workspace's `apps/`.
 */
export const resolveTargetApp = async (cwd: string, app?: string) => {
  if (app) {
    const root = await findWorkspaceRoot(cwd) ?? cwd
    const candidates = [resolve(cwd, app), join(root, 'apps', app)]
    const dir = candidates.find(findNuxtConfig)
    if (!dir) throw new Error(`No nuxt.config found in ${candidates.join(' or ')}`)
    return dir
  }
  if (findNuxtConfig(cwd)) return cwd

  const root = await findWorkspaceRoot(cwd)
  const apps = root ? (await listDirs(join(root, 'apps'))).filter(findNuxtConfig) : []
  if (apps.length === 1) return apps[0]!
  if (apps.length === 0) throw new Error(`No Nuxt app found in ${cwd}. Pass --app <dir>.`)
  throw new Error(`Several Nuxt apps found (${apps.map(dir => relative(root!, dir)).join(', ')}). Pass --app <name>.`)
}

/** Adds the modules to `modules` in the Nuxt config file. Returns the ones that were not there yet. */
export const addModulesToConfig = async (configPath: string, modules: string[]) => {
  const mod = parseModule(await readFile(configPath, 'utf-8'))
  const config = getDefaultExportOptions(mod)
  const added = modules.filter(name => !config.modules?.includes(name))
  for (const name of added) addNuxtModule(mod, name)
  if (added.length) await writeFile(configPath, `${generateCode(mod).code.trimEnd()}\n`, 'utf-8')
  return added
}

/** The dependencies of the app's package.json (empty when it has none). */
export const appDependencies = async (appDir: string) => {
  const pkg = await readPackage(appDir).catch(() => undefined)
  return { ...pkg?.devDependencies, ...pkg?.dependencies } as Record<string, string>
}

/**
 * Asks which modules to add, from `module list`, leaving out the ones the app already depends on. Only `@frigear-nu`
 * modules unless `all`: anyone can tag a package `frigear-module`, so third-party ones are opt-in and marked.
 */
export const pickModules = async (installed: Record<string, string>, { all = false } = {}) => {
  if (!process.stdin.isTTY) throw new Error('Pass the modules to add, e.g. `add forms users`, or run it in a terminal to pick them.')
  const available = (await searchModules())
    .filter(mod => !installed[mod.name] && (all || mod.firstParty))
  if (!available.length) throw new Error(`Every published ${all ? '' : 'Frigear '}module is already in this app.`)
  const picked = await consola.prompt('Modules to add (space to select, enter to install)', {
    type: 'multiselect',
    required: true,
    cancel: 'reject',
    options: available.map(mod => ({
      value: mod.name,
      label: mod.firstParty ? shortModuleName(mod.name) : mod.name,
      hint: mod.firstParty ? mod.description : `third-party, not reviewed by Frigear${mod.description ? ` · ${mod.description}` : ''}`,
    })),
  })
  // clack resolves with the values; consola's types say the option objects
  return (picked as unknown[]).map(item => typeof item === 'string' ? item : (item as { value: string }).value)
}

/**
 * The `nuxt.config` entry of each module: from its installed package.json, else from the registry for third-party
 * modules (first-party modules export at the package root), else the package name.
 */
const resolveEntries = async (modules: string[], appDir: string) => Promise.all(modules.map(async (name) => {
  const installed = await readPackage(join(appDir, 'node_modules', name)).catch(() => undefined)
  if (installed) return moduleEntry({ name, exports: installed.exports })
  if (isFirstParty(name)) return name
  return (await fetchModuleInfo(name).catch(() => undefined))?.entry ?? name
}))

export default defineCommand({
  meta: {
    name: 'add',
    description: 'Install Frigear modules in a Nuxt app and add them to its nuxt.config',
  },
  args: defineCommandArgs({
    modules: {
      type: 'positional',
      description: 'Modules to add e.g. forms or @frigear-nu/forms (none: pick from a list)',
      required: false,
    },
    app: {
      type: 'string',
      description: 'App to add the modules to: a path, or a folder under apps/',
    },
    install: {
      type: 'boolean',
      description: 'Install the packages (--no-install to only edit nuxt.config)',
      default: true,
    },
    all: {
      type: 'boolean',
      description: 'Also offer third-party modules (packages with the frigear-module keyword) in the list',
      default: false,
    },
  }),
  async run({ args }) {
    const logger = consola.withTag('add')
    const fail = (error: unknown) => {
      logger.error(error instanceof Error ? error.message : error)
      return process.exit(1)
    }
    const appDir = await resolveTargetApp(resolve(args.cwd), args.app).catch(fail)
    const configPath = findNuxtConfig(appDir)!

    // `args.modules` is only the first positional; `args._` holds all of them
    const named = args._.map(String)
    const modules = [...new Set(named.length
      ? named.map(resolveModuleName)
      : await pickModules(await appDependencies(appDir), { all: args.all }).catch(fail))]

    const thirdParty = modules.filter(name => !isFirstParty(name))
    if (thirdParty.length)
      logger.warn(`Third-party, not reviewed by Frigear: ${thirdParty.join(', ')}. Installing runs its code in your app.`)

    if (args.install) {
      logger.start(`Installing ${modules.join(', ')} in ${appDir}`)
      await addDeps(modules, appDir)
    }

    const entries = await resolveEntries(modules, appDir)
    const added = await addModulesToConfig(configPath, entries).catch((error) => {
      logger.warn(`Could not edit ${configPath}: ${error instanceof Error ? error.message : error}`)
      logger.info(`Add these to \`modules\` yourself:\n${entries.map(name => `  '${name}',`).join('\n')}`)
      return undefined
    })
    if (added) {
      if (added.length) logger.success(`Added ${added.join(', ')} to ${configPath}`)
      else logger.info(`Already in ${configPath}`)
    }

    const dependencies = await appDependencies(appDir)
    for (const name of modules) {
      const pkg = await readPackage(join(appDir, 'node_modules', name)).catch(() => undefined)
      if (pkg?.homepage) logger.info(`${name}: options, policies and migrations at ${pkg.homepage}`)
      const optional = Object.keys(pkg?.peerDependencies ?? {})
        .filter(peer => isModuleName(peer) && !dependencies[peer] && !modules.includes(peer))
      if (optional.length) logger.info(`${name} works with: ${optional.map(shortModuleName).join(', ')} (\`module add <name>\`)`)
    }
    logger.info('Modules that add tables need a migration: run `pnpm db:generate` and commit it.')
  },
})
