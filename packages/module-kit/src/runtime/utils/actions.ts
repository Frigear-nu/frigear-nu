import { isAbsolute, resolve } from 'node:path'
import { addServerImports, addTypeTemplate, createResolver } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { defineVirtualRegistry } from './registry'
import { isClientOnlyApp } from './client-only'

import type {
  RecordedActionCatalogueEntry,
  RecordedActionListenerRegistration,
  RecordedActionsRegistration,
} from '../server/actions'

export type {
  RecordedActionCatalogueEntry,
  RecordedActionDefinition,
  RecordedActionKind,
  RecordedActionListenerMode,
  RecordedActionListenerRegistration,
  RecordedActionShare,
  RecordedActionsRegistration,
} from '../server/actions'

declare module '@nuxt/schema' {
  interface NuxtOptions {
    /** The action catalogue (`registerActions`), by action id. */
    _recordedActions?: Record<string, RecordedActionCatalogueEntry>
    /** The action listeners (`registerActionListener`), in registration order. */
    _actionListeners?: Required<RecordedActionListenerRegistration>[]
    /** Whether the `#recorded-actions` registry is defined. */
    _recordedActionsRegistry?: boolean
  }
}

const ACTION_ID = /^[a-z][\w-]*(?:\.[a-z][\w-]*)+$/i
const NAME = /^[\w.:-]+$/
const PREFIX = '[@frigear-nu/module-kit]'

/** The action catalogue (`registerActions`), by id. */
export function getRecordedActions(nuxt: Nuxt): Record<string, RecordedActionCatalogueEntry> {
  return { ...nuxt.options._recordedActions }
}

/** The action listeners (`registerActionListener`), in registration order. */
export function getActionListeners(nuxt: Nuxt): Required<RecordedActionListenerRegistration>[] {
  return [...nuxt.options._actionListeners ?? []]
}

/**
 * Adds a module's actions to the catalogue, so `recordAction` knows their kind and whether they belong in a feed, and
 * the app's types know their ids. Call it from the module's `setup()`, then record each one where it happens:
 *
 * ```ts
 * registerActions(nuxt, {
 *   module: 'crew',
 *   actions: {
 *     'crew.member.approved': { kind: 'change', feed: true, icon: 'i-lucide-user-check' },
 *     'crew.mediaOptOuts.exported': { kind: 'download' },
 *   },
 * })
 * ```
 *
 * An id is `<module>.<thing>.<verb>`; its label is `audit.actions.<id>` in the module's locale files unless `labelKey`
 * says otherwise. Registering the same id twice with a different definition throws.
 */
export function registerActions(nuxt: Nuxt, registration: RecordedActionsRegistration): void {
  if (!NAME.test(registration.module ?? '')) {
    throw new Error(`${PREFIX} registerActions: invalid module ${JSON.stringify(registration.module)}.`)
  }
  const catalogue = nuxt.options._recordedActions ||= {}
  for (const [id, definition] of Object.entries(registration.actions ?? {})) {
    if (!ACTION_ID.test(id)) throw new Error(`${PREFIX} registerActions: invalid action id ${JSON.stringify(id)} (\`<module>.<thing>.<verb>\`).`)
    const entry: RecordedActionCatalogueEntry = {
      module: registration.module,
      kind: definition.kind,
      feed: definition.feed === true,
      share: definition.share === 'group' ? 'group' : 'subject',
      ...(definition.icon ? { icon: definition.icon } : {}),
      labelKey: definition.labelKey || `audit.actions.${id}`,
    }
    const existing = catalogue[id]
    if (existing && JSON.stringify(existing) !== JSON.stringify(entry)) {
      throw new Error(`${PREFIX} registerActions: "${id}" is already registered by ${existing.module} with another definition.`)
    }
    catalogue[id] = entry
  }
  ensureRecordedActionsRegistry(nuxt)
}

/**
 * Adds a listener that every recorded action is handed to (`recordAction`): the audit log and the activity feed are
 * two. Call it from your module's `setup()`:
 *
 * ```ts
 * registerActionListener(nuxt, { name: 'activity', handler: resolver.resolve('./runtime/server/listener'), mode: 'background' })
 * ```
 *
 * A listener that throws is logged and never fails the request. With no listener at all, `recordAction` logs the action
 * to the console (ids only).
 */
export function registerActionListener(nuxt: Nuxt, registration: RecordedActionListenerRegistration): void {
  if (!NAME.test(registration.name ?? '')) {
    throw new Error(`${PREFIX} registerActionListener: invalid name ${JSON.stringify(registration.name)} (letters, digits, \`_ . : -\`).`)
  }
  if (!registration.handler) throw new Error(`${PREFIX} registerActionListener: "${registration.name}" has no handler.`)
  const mode = registration.mode ?? 'await'
  if (mode !== 'await' && mode !== 'background') throw new Error(`${PREFIX} registerActionListener: "${registration.name}" has an unknown mode ${JSON.stringify(mode)}.`)
  const listeners = nuxt.options._actionListeners ||= []
  if (listeners.some(entry => entry.name === registration.name)) {
    throw new Error(`${PREFIX} registerActionListener: "${registration.name}" is already registered.`)
  }
  const handler = isAbsolute(registration.handler) ? registration.handler : resolve(nuxt.options.rootDir, registration.handler)
  listeners.push({ name: registration.name, handler, mode })
  ensureRecordedActionsRegistry(nuxt)
}

/** Source of `#recorded-actions`: `actions` (the catalogue, by id) and `listeners` (`{ name, mode, listener }`, in order). */
export function recordedActionsTemplate(data: { actions: Record<string, RecordedActionCatalogueEntry>, listeners: Required<RecordedActionListenerRegistration>[] }): string {
  const sorted = Object.fromEntries(Object.entries(data.actions).sort(([a], [b]) => a.localeCompare(b)))
  return [
    ...data.listeners.map((listener, index) => `import listener${index} from ${JSON.stringify(listener.handler)}`),
    `export const actions = ${JSON.stringify(sorted, null, 2)}`,
    `export const listeners = [${data.listeners.map((listener, index) => `\n  { name: ${JSON.stringify(listener.name)}, mode: ${JSON.stringify(listener.mode)}, listener: listener${index} },`).join('')}\n]`,
    '',
  ].join('\n')
}

/** The type declarations of the app's action ids: one key of `FrigearRecordedActions` per catalogued action. */
export function recordedActionsTypes(actions: Record<string, RecordedActionCatalogueEntry>): string {
  const ids = Object.keys(actions).sort()
  return [
    'declare global {',
    '  interface FrigearRecordedActions {',
    ...ids.map(id => `    ${JSON.stringify(id)}: true`),
    '  }',
    '}',
    'export {}',
    '',
  ].join('\n')
}

/**
 * Defines the `#recorded-actions` server registry, its types and the `recordAction` / `recordSystemAction` server
 * auto-imports, once. Module-kit calls it from its own `setup()`, so they exist with nothing registered too.
 */
export function ensureRecordedActionsRegistry(nuxt: Nuxt): void {
  if (nuxt.options._recordedActionsRegistry) return
  // A client-only app has no server to record on (see `isClientOnlyApp`).
  if (isClientOnlyApp(nuxt)) return
  nuxt.options._recordedActionsRegistry = true
  const resolver = createResolver(import.meta.url)

  defineVirtualRegistry(nuxt, {
    filename: '#recorded-actions',
    target: 'server',
    collect: () => ({ actions: getRecordedActions(nuxt), listeners: getActionListeners(nuxt) }),
    contents: recordedActionsTemplate,
  })

  const server = resolver.resolve('../server/actions')
  addTypeTemplate({
    filename: 'types/recorded-actions-registry.d.ts',
    getContents: () => `declare module '#recorded-actions' {
  export const actions: Record<string, import(${JSON.stringify(server)}).RecordedActionCatalogueEntry>
  export const listeners: Array<{ name: string, mode: import(${JSON.stringify(server)}).RecordedActionListenerMode, listener: import(${JSON.stringify(server)}).ActionListener }>
}
export {}
`,
  }, { nitro: true, nuxt: true })
  addTypeTemplate({
    filename: 'types/recorded-actions.d.ts',
    getContents: () => recordedActionsTypes(getRecordedActions(nuxt)),
  }, { nitro: true, nuxt: true })

  addServerImports([
    { name: 'recordAction', from: resolver.resolve('../server/record-action') },
    { name: 'recordSystemAction', from: resolver.resolve('../server/record-action') },
    { name: 'recordPath', from: resolver.resolve('../server/record-action') },
  ])
}
