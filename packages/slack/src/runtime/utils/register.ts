import { relative } from 'node:path'
import { resolveFiles } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import type { RegisteredSlackHandler, SlackHandlerKind } from '../../types'

export type RegisterSlackHandlerOptions = RegisteredSlackHandler

type SlackInNuxt = { _handlers?: RegisteredSlackHandler[] }

const KINDS: readonly SlackHandlerKind[] = ['command', 'event', 'action', 'view', 'shortcut', 'message']

/**
 * Build-time API for modules to add a Slack handler: a file whose default export is a `defineSlack*(...)` result. Call
 * it from `setup()`, in any order; the files are bundled once every module is done (no runtime scanning).
 *
 * ```ts
 * registerSlackHandler(nuxt, { kind: 'command', file: resolver.resolve('./runtime/server/slack/shifts-command') })
 * ```
 */
export function registerSlackHandler(nuxt: Nuxt, options: RegisterSlackHandlerOptions): void {
  if (options.kind && !KINDS.includes(options.kind)) {
    throw new Error(`[@frigear-nu/slack] Unknown handler kind ${JSON.stringify(options.kind)} (one of ${KINDS.join(', ')}).`)
  }
  const options_ = nuxt.options as unknown as { slack?: SlackInNuxt }
  options_.slack ||= {}
  const handlers = (options_.slack._handlers ||= [])
  if (!handlers.some(entry => entry.file === options.file)) handlers.push({ file: options.file, ...(options.kind ? { kind: options.kind } : {}) })
}

/** The handlers registered with `registerSlackHandler`. */
export function getRegisteredSlackHandlers(nuxt: Nuxt): RegisteredSlackHandler[] {
  return [...((nuxt.options as unknown as { slack?: SlackInNuxt }).slack?._handlers ?? [])]
}

/** The kind a file's folder names (`commands/ping.ts` is a command), if any. */
export function slackKindFromPath(path: string): SlackHandlerKind | undefined {
  const folder = path.split(/[\\/]/)[0]
  const kind = folder?.replace(/s$/, '') as SlackHandlerKind | undefined
  return kind && KINDS.includes(kind) ? kind : undefined
}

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

/**
 * The source of the `#slack/handlers` virtual module: every file imported as a namespace (so a file without a default
 * export is reported at runtime instead of failing the build), in order.
 */
export function slackHandlersTemplate(entries: readonly RegisteredSlackHandler[], rootDir?: string): string {
  const imports = entries.map((entry, index) => `import * as handler${index} from ${JSON.stringify(entry.file.replace(/\.(?:ts|js|mts|mjs)$/, ''))}`)
  const list = entries.map((entry, index) => {
    const source = rootDir ? relative(rootDir, entry.file) : entry.file
    return `{ source: ${JSON.stringify(source)}, kind: ${JSON.stringify(entry.kind ?? null)}, handler: handler${index}.default }`
  })
  return `${imports.join('\n')}\nexport const handlers = [${list.join(', ')}]\n`
}
