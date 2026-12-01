import { defineCommand, runMain, type ArgsDef, type CommandDef } from 'citty'
import consola from 'consola'
import pkg from '../package.json' with { type: 'json' }

/** An old command name that still runs the command, hidden from `--help`, with a warning that names the new one. */
const deprecatedAlias = <T extends ArgsDef>(alias: string, replacement: string, load: () => Promise<CommandDef<T>>) => async (): Promise<CommandDef<T>> => {
  const command = await load()
  const meta = typeof command.meta === 'function' ? await command.meta() : await command.meta
  return {
    ...command,
    meta: { ...meta, name: alias, hidden: true, description: `Deprecated: use \`${replacement}\`` },
    run: async (context) => {
      consola.warn(`\`${alias}\` is deprecated, use \`${replacement}\``)
      return command.run?.(context)
    },
  }
}

export const mainCmd = defineCommand({
  meta: {
    name: 'frigear-nu',
    version: pkg.version,
    description: 'Scaffold Frigear projects, apps and modules, and upgrade them',
  },
  subCommands: {
    'init': () => import('./commands/init.ts').then(module => module.default),
    'platform': () => import('./commands/platform/index.ts').then(module => module.default),
    'module': () => import('./commands/module/index.ts').then(module => module.default),
    'add': () => import('./commands/add.ts').then(module => module.default),
    'app:create': () => import('./commands/app-create.ts').then(module => module.default),
    'package:rename': () => import('./commands/package-rename.ts').then(module => module.default),
    'upgrade': () => import('./commands/upgrade.ts').then(module => module.default),
    'prepare': () => import('./commands/prepare/index.ts').then(module => module.default),
    'module:create': deprecatedAlias('module:create', 'module create', () => import('./commands/module-create.ts').then(module => module.default)),
    'module:folder': deprecatedAlias('module:folder', 'module folder', () => import('./commands/module-folder.ts').then(module => module.default)),
    'module:move': deprecatedAlias('module:move', 'module move', () => import('./commands/module-move.ts').then(module => module.default)),
  },
})

export default async function main() {
  await runMain(mainCmd)
}
