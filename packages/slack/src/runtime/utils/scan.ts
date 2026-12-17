import { relative } from 'node:path'
import { resolveFiles } from '@nuxt/kit'
import type { RegisteredSlackHandler } from '../../types'
import { slackKindFromPath } from './register'

// Build time only (it needs `@nuxt/kit`), so it is not exported from `@frigear-nu/slack/utils`: that entry is also
// imported by handler files, which Nitro bundles.

/**
 * The handler files under `dirs` (every layer's `handlersDir`), recursively. Files and folders starting with `_` and
 * `.d.ts` files are skipped, so helpers can live next to handlers as `_shared.ts`.
 */
export async function scanSlackHandlers(dirs: string[]): Promise<RegisteredSlackHandler[]> {
  const found: RegisteredSlackHandler[] = []
  for (const dir of dirs) {
    const files = await resolveFiles(dir, '**/*.{ts,js,mts,mjs}', { ignore: ['**/*.d.ts', '**/_*', '**/_*/**'] })
    for (const file of files.sort()) {
      const kind = slackKindFromPath(relative(dir, file))
      found.push({ file, ...(kind ? { kind } : {}) })
    }
  }
  return found
}
