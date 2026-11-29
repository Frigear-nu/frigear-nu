import { defineCommand } from 'citty'
import consola from 'consola'
import { resolve } from 'node:path'
import { searchModules, shortModuleName } from '../../modules/registry.ts'
import { defineCommandArgs } from '../../utils/args.ts'
import { appDependencies, resolveTargetApp } from '../add.ts'

export default defineCommand({
  meta: {
    name: 'list',
    description: 'List the Frigear modules on npm (first-party, and third-party ones with the frigear-module keyword)',
  },
  args: defineCommandArgs({
    search: {
      type: 'string',
      description: 'Only modules whose name or description contains this text',
    },
    app: {
      type: 'string',
      description: 'App to mark installed modules in: a path, or a folder under apps/',
    },
    json: {
      type: 'boolean',
      description: 'Print JSON',
      default: false,
    },
  }),
  async run({ args }) {
    const logger = consola.withTag('module list')
    const modules = await searchModules(args.search).catch((error) => {
      logger.error(error instanceof Error ? error.message : error)
      return process.exit(1)
    })
    // Marking installed modules is a bonus: outside an app there is nothing to mark
    const appDir = await resolveTargetApp(resolve(args.cwd), args.app).catch(() => undefined)
    const installed = appDir ? await appDependencies(appDir) : {}

    if (args.json) {
      process.stdout.write(`${JSON.stringify(modules.map(mod => ({ ...mod, installed: installed[mod.name] })), null, 2)}\n`)
      return
    }
    if (!modules.length) {
      logger.info(args.search ? `No modules match "${args.search}".` : 'No modules found.')
      return
    }
    const label = (name: string) => shortModuleName(name)
    const width = Math.max(...modules.map(mod => label(mod.name).length))
    const versionWidth = Math.max(...modules.map(mod => mod.version.length))
    const columns = process.stdout.columns || 120
    const lines = modules.map((mod) => {
      const line = [installed[mod.name] ? '✔' : ' ', label(mod.name).padEnd(width), mod.version.padEnd(versionWidth), mod.description ?? '']
        .join('  ').trimEnd()
      return line.length > columns ? `${line.slice(0, columns - 1)}…` : line
    })
    process.stdout.write(`${lines.join('\n')}\n\n`)
    logger.info(`${modules.length} modules${appDir ? ', ✔ = in this app' : ''}. Details: \`module info <name>\`, install: \`module add [names...]\`.`)
  },
})
