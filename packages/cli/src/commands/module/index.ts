import { defineCommand } from 'citty'

export default defineCommand({
  meta: {
    name: 'module',
    description: 'Find, inspect and install Frigear modules, and scaffold or refactor your own',
  },
  subCommands: {
    list: () => import('./list.ts').then(module => module.default),
    info: () => import('./info.ts').then(module => module.default),
    add: () => import('../add.ts').then(module => module.default),
    create: () => import('../module-create.ts').then(module => module.default),
    folder: () => import('../module-folder.ts').then(module => module.default),
    move: () => import('../module-move.ts').then(module => module.default),
  },
})
