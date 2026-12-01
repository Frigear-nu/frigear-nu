import { defineCommand } from 'citty'
import consola from 'consola'
import { resolve } from 'node:path'
import { findModule, isFirstParty, isModuleName, shortModuleName } from '../../modules/registry.ts'
import { defineCommandArgs } from '../../utils/args.ts'
import { appDependencies, resolveTargetApp } from '../add.ts'

export default defineCommand({
  meta: {
    name: 'info',
    description: 'Show a module: description, version, docs, the modules it pulls in and how to install it',
  },
  args: defineCommandArgs({
    module: {
      type: 'positional',
      description: 'The module: users, or a full package name such as @frigear-nu/users or @acme/thing',
      required: true,
    },
    app: {
      type: 'string',
      description: 'App to compare the installed version with: a path, or a folder under apps/',
    },
    json: {
      type: 'boolean',
      description: 'Print JSON',
      default: false,
    },
  }),
  async run({ args }) {
    const logger = consola.withTag('module info')
    const info = await findModule(args.module).catch((error) => {
      logger.error(error instanceof Error ? error.message : error)
      return process.exit(1)
    })
    if (!info) {
      logger.error(`No published module named ${args.module}. \`module list\` shows the ones there are.`)
      return process.exit(1)
    }
    const appDir = await resolveTargetApp(resolve(args.cwd), args.app).catch(() => undefined)
    const installed = appDir ? (await appDependencies(appDir))[info.name] : undefined

    const pullsIn = Object.keys(info.dependencies ?? {}).filter(name => isModuleName(name))
    const worksWith = Object.keys(info.peerDependencies ?? {}).filter(name => isModuleName(name))

    if (args.json) {
      process.stdout.write(`${JSON.stringify({
        name: info.name,
        firstParty: isFirstParty(info.name),
        version: info.version,
        description: info.description,
        entry: info.entry,
        installed,
        homepage: info.homepage,
        repository: info.repositoryUrl,
        license: info.license,
        deprecated: info.deprecated,
        pullsIn,
        worksWith,
      }, null, 2)}\n`)
      return
    }

    const short = shortModuleName(info.name)
    const rows: [string, string | undefined][] = [
      ['Publisher', isFirstParty(info.name) ? 'Frigear' : 'third-party, not reviewed by Frigear'],
      ['Version', info.version],
      ['Deprecated', info.deprecated],
      ['Installed', appDir ? installed ?? 'no' : undefined],
      ['Docs', info.homepage],
      ['Repository', info.repositoryUrl],
      ['License', info.license],
      ['nuxt.config', info.entry !== info.name ? `'${info.entry}'` : undefined],
      ['Pulls in', pullsIn.length ? pullsIn.map(shortModuleName).join(', ') : undefined],
      ['Works with', worksWith.length ? `${worksWith.map(shortModuleName).join(', ')} (optional)` : undefined],
    ]
    const shown = rows.filter((row): row is [string, string] => Boolean(row[1]))
    const width = Math.max(...shown.map(([key]) => key.length))
    process.stdout.write(`${[
      `${info.name}${info.description ? `\n${info.description}` : ''}`,
      '',
      ...shown.map(([key, value]) => `${`${key}:`.padEnd(width + 1)}  ${value}`),
      '',
      info.deprecated ? 'Deprecated: not for new apps.' : `Install: pnpx @frigear-nu/cli module add ${short}`,
    ].join('\n')}\n`)
  },
})
