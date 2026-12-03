import type { H3Event } from 'h3'

// Recorded actions: a module records what happened once (`recordAction`), and every installed listener gets it (the
// audit log, the activity feed). Framework free apart from the h3 event type, so the dispatch is testable without Nitro;
// the Nitro-bound `recordAction` / `recordSystemAction` (`./record-action`) feed it the app's registry.

declare global {
  /**
   * Every catalogued action id, as keys. Filled in by the type template module-kit generates from `registerActions`
   * (`.nuxt/types/recorded-actions.d.ts`); empty where nothing is generated (a module package's own build), so
   * `RecordedActionId` is `string` there.
   */
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface FrigearRecordedActions {}
}

type KeysOr<T, Fallback> = [keyof T] extends [never] ? Fallback : Extract<keyof T, string>

/** A catalogued action id (`crew.member.approved`). `string` until the app's types are generated (`nuxi prepare`). */
export type RecordedActionId = KeysOr<FrigearRecordedActions, string>

/**
 * What kind of thing an action is: `download` (people's data left as a file), `change` (a record was changed),
 * `access` (something was read), `security` (who someone is or what they may do changed) or `other`.
 */
export type RecordedActionKind = 'download' | 'change' | 'access' | 'security' | 'other'

/** One action of the catalogue, as a module declares it in `registerActions`. */
export interface RecordedActionDefinition {
  kind: RecordedActionKind
  /**
   * Whether it belongs in an activity feed (`@frigear-nu/activity`): something the people around the record would want
   * to see, such as a crew application approved. Leave it out for downloads, security changes and anything else only
   * staff reviewing the audit log should see. Off by default.
   */
  feed?: boolean
  /**
   * Who a feed shows it to, besides staff. `subject` (the default): only the users it was about (its `user` scopes),
   * worded for them ("Approved your crew application"). `group`: also everyone in its other scopes, such as the crew of
   * an operation. Only for something members do themselves or news for the whole group, never a decision about one
   * person; its target label then names no one.
   */
  share?: RecordedActionShare
  /** An icon for the feed, such as `i-lucide-user-check`. Left out, the feed picks one by `kind`. */
  icon?: string
  /** The i18n key of its label. Left out, it is `audit.actions.<action>`, kept in the module's own locale files. */
  labelKey?: string
}

/** Who a feed shows an action to, besides staff: the users it was about (`subject`), or its whole group (`group`). */
export type RecordedActionShare = 'subject' | 'group'

/** What `registerActions` takes: the module and its actions, by id (`<module>.<thing>.<verb>`). */
export interface RecordedActionsRegistration {
  /** The module that records them, as it shows in the audit log (`crew`). */
  module: string
  actions: Record<string, RecordedActionDefinition>
}

/** A catalogued action as the registry keeps it: the definition with its module and label key filled in. */
export interface RecordedActionCatalogueEntry {
  module: string
  kind: RecordedActionKind
  feed: boolean
  share: RecordedActionShare
  icon?: string
  labelKey: string
}

/** How a listener runs: `await` in turn before `recordAction` returns, `background` after the response. */
export type RecordedActionListenerMode = 'await' | 'background'

/** What `registerActionListener` takes. */
export interface RecordedActionListenerRegistration {
  /** A unique name, for the log and the results `recordAction` answers (`audit-log`). */
  name: string
  /**
   * Server file whose default export is a `defineActionListener(...)` (`@frigear-nu/module-kit/server`), absolute
   * (`resolver.resolve(...)`) or relative to the app's `rootDir`.
   */
  handler: string
  /**
   * `await` (the default) runs before `recordAction` returns, one listener after the other: for a record that must be
   * there, such as the audit log. `background` runs after the response (`event.waitUntil`), for anything that may lag.
   */
  mode?: RecordedActionListenerMode
}

/** How the actor called: a cookie session, an API token, an OAuth token, the system (`recordSystemAction`), or nobody signed in. */
export type RecordedActionCredential = 'session' | 'token' | 'oauth' | 'system' | 'anonymous'

/** A display name: one text, or one per locale. */
export type RecordedActionLabel = string | Record<string, string>

/** The record an action was done to. `label` is for a feed (a team's name); listeners that keep it for good leave it out. */
export interface RecordedActionTarget {
  /** The kind of record, such as `crew-member` or `form`. */
  type: string
  id: string | number
  /**
   * A short display name for a feed, such as the team's or the form's name: one text, or one per locale
   * (`{ en, da }`). Never a person's name or contact details.
   */
  label?: RecordedActionLabel | null
  /**
   * Where staff open the record in the app, without the locale prefix (`/admin/forms/frm_1`), for a feed to link to.
   * Leave it out when there is no page for it.
   */
  path?: string | null
}

/**
 * Something an action happened in or someone it was about: an `operation`, a `team`, a `user`. A feed shows an action to
 * the users of its `user` scopes, and, for a `group` action only (`RecordedActionDefinition.share`), to the people whose
 * own scopes (`activity:scopes:resolve`) include one of its other scopes. Pass every scope that applies: the catalogue,
 * not the call, decides how far it goes.
 */
export interface RecordedActionScope {
  type: string
  id: string | number
}

/** What `recordAction` and `recordSystemAction` take besides the action id. */
export interface RecordActionInput {
  target?: RecordedActionTarget | null
  scopes?: RecordedActionScope[]
  /** Facts about the action: a status it came from, a count, the filters of an export. Never personal data or search terms. */
  data?: Record<string, unknown> | null
  /**
   * The actor, when it is not the caller of the request (a sign-in, before the session exists). Left out, it is the
   * caller; `null` is nobody.
   */
  actorId?: string | number | null
  /** For an action outside the catalogue only (`recordAudit` of older code): its kind. The catalogue wins. */
  kind?: RecordedActionKind
  /** For an action outside the catalogue only: its module. The catalogue wins. */
  module?: string
}

/** A recorded action, as every listener gets it. */
export interface RecordedAction {
  /** The action id, `crew.member.approved`. */
  action: string
  module: string
  kind: RecordedActionKind
  /** Whether the catalogue marks it for an activity feed. */
  feed: boolean
  /** Who a feed shows it to besides staff (`RecordedActionDefinition.share`). */
  share: RecordedActionShare
  icon: string | null
  labelKey: string
  /** The user who did it, as text; `null` for the system or nobody signed in. */
  actorId: string | null
  credential: RecordedActionCredential
  target: { type: string, id: string, label: RecordedActionLabel | null, path: string | null } | null
  scopes: Array<{ type: string, id: string }>
  data: Record<string, unknown> | null
  at: Date
}

/** What a listener gets besides the action: the request it was recorded in, when there was one. */
export interface ActionListenerContext {
  event?: H3Event
}

export type ActionListener = (action: RecordedAction, context: ActionListenerContext) => unknown

/**
 * The default export of a listener file (`registerActionListener`). Its return value is what `recordAction` answers for
 * it under `results` (an `await` listener only), for a wrapper such as `recordAudit` that hands back what it stored.
 *
 * ```ts
 * export default defineActionListener(async (action, { event }) => {
 *   if (!action.feed) return
 *   await storeInFeed(action)
 * })
 * ```
 */
export function defineActionListener(listener: ActionListener): ActionListener {
  return listener
}

/** The app's registry, as `#recorded-actions` holds it. */
export interface RecordedActionsRegistry {
  actions: Record<string, RecordedActionCatalogueEntry>
  listeners: Array<{ name: string, mode: RecordedActionListenerMode, listener: ActionListener }>
}

/** What `recordAction` answers: the action as listeners got it, and what each `await` listener returned, by name. */
export interface RecordActionResult {
  action: RecordedAction
  results: Record<string, unknown>
}

/** Who called and how, from the auth context `@frigear-nu/auth` keeps on the event (`event.context.auth`). */
export function recordedActionCallerOf(event: H3Event | undefined): { actorId: string | null, credential: RecordedActionCredential } {
  if (!event) return { actorId: null, credential: 'system' }
  const principal = (event.context as { auth?: { kind?: string, user?: { id?: string | number } | null } | null }).auth
  if (!principal?.user || principal.user.id === undefined || principal.user.id === null) return { actorId: null, credential: 'anonymous' }
  const credential: RecordedActionCredential = principal.kind === 'user-token' ? 'token' : principal.kind === 'oauth' ? 'oauth' : 'session'
  return { actorId: String(principal.user.id), credential }
}

/** Builds the action listeners get: the catalogue entry, the caller (unless `actorId` is given) and the input, as text ids. */
export function buildRecordedAction(registry: Pick<RecordedActionsRegistry, 'actions'>, event: H3Event | undefined, action: string, input: RecordActionInput = {}, options: { system?: boolean, now?: Date } = {}): RecordedAction {
  const entry = registry.actions[action]
  const caller = recordedActionCallerOf(options.system ? undefined : event)
  const actorId = input.actorId === undefined ? caller.actorId : input.actorId === null ? null : String(input.actorId)
  return {
    action,
    module: entry?.module ?? input.module ?? action.split('.')[0]!,
    kind: entry?.kind ?? input.kind ?? 'other',
    feed: entry?.feed ?? false,
    share: entry?.share ?? 'subject',
    icon: entry?.icon ?? null,
    labelKey: entry?.labelKey ?? `audit.actions.${action}`,
    actorId,
    credential: caller.credential,
    target: input.target ? { type: input.target.type, id: String(input.target.id), label: input.target.label ?? null, path: input.target.path ?? null } : null,
    scopes: (input.scopes ?? []).map(scope => ({ type: scope.type, id: String(scope.id) })),
    data: input.data ?? null,
    at: options.now ?? new Date(),
  }
}

const warned = new Set<string>()

/**
 * Hands `action` to every listener of `registry`: the `await` ones in turn, then the `background` ones through
 * `event.waitUntil` (awaited when there is no event to keep them alive). A listener that throws is logged; nothing is
 * thrown. With no listener, the action is logged to the console with its ids only (never `data`). `dev` warns about an
 * action outside the catalogue; `system` records it as the system's, even with a request (a webhook).
 */
export async function dispatchRecordedAction(registry: RecordedActionsRegistry, event: H3Event | undefined, action: string, input: RecordActionInput = {}, options: { dev?: boolean, system?: boolean } = {}): Promise<RecordActionResult> {
  if (options.dev && !registry.actions[action] && !warned.has(action)) {
    warned.add(action)
    console.warn(`[actions] "${action}" is not in the catalogue: register it with registerActions() in its module's setup().`)
  }
  const recorded = buildRecordedAction(registry, event, action, input, { system: options.system })
  const results: Record<string, unknown> = {}

  if (!registry.listeners.length) {
    console.info(`[actions] ${action}`, {
      actor: recorded.actorId,
      target: recorded.target ? { type: recorded.target.type, id: recorded.target.id } : null,
      scopes: recorded.scopes,
    })
    return { action: recorded, results }
  }

  const context: ActionListenerContext = event ? { event } : {}
  const run = async (name: string, listener: ActionListener) => {
    try {
      return await listener(recorded, context)
    }
    catch (error) {
      console.error(`[actions] the "${name}" listener failed for "${action}"`, error)
      return undefined
    }
  }

  for (const { name, mode, listener } of registry.listeners) {
    if (mode === 'await') results[name] = await run(name, listener)
  }

  const background = registry.listeners.filter(entry => entry.mode === 'background')
  if (background.length) {
    const promise = Promise.all(background.map(({ name, listener }) => run(name, listener))).then(() => undefined)
    const waitUntil = (event as { waitUntil?: (promise: Promise<unknown>) => void } | undefined)?.waitUntil
    if (typeof waitUntil === 'function') waitUntil.call(event, promise)
    else await promise
  }

  return { action: recorded, results }
}

/**
 * `pattern` (a page path such as `/admin/forms/:id`) with `:id` (and a `(\d+)` matcher after it) filled in, plus
 * `query`; `null` when `pattern` is unset. `recordPath` reads the pattern from a module's runtime config.
 */
export function fillRecordPath(pattern: string | null | undefined, id: string | number, query?: Record<string, string>): string | null {
  if (!pattern) return null
  const path = pattern.replace(/:id(\([^)]*\))?/, encodeURIComponent(String(id)))
  const search = query ? new URLSearchParams(query).toString() : ''
  return search ? `${path}?${search}` : path
}
