import type { H3Event } from 'h3'
import { actions, listeners } from '#recorded-actions'
import { useRuntimeConfig } from 'nuxt/server'
import { dispatchRecordedAction, fillRecordPath } from './actions'
import type { RecordActionInput, RecordActionResult, RecordedActionId } from './actions'

// Server auto-imports of module-kit: the app's registry (`#recorded-actions`, from `registerActions` and
// `registerActionListener`) bound to the shared dispatch.

const registry = { actions, listeners }

/**
 * Records that the caller of `event` did `action`, a catalogued id (`registerActions`): the actor and how they called
 * (session, token, OAuth) come from the request's auth context. Every listener gets it (the audit log, the activity
 * feed); a listener that fails is logged and never fails the request, since the action has happened. With no listener
 * installed, the action is logged to the console (ids only).
 *
 * ```ts
 * await recordAction(event, 'crew.member.approved', {
 *   target: { type: 'crew-member', id: member.id },
 *   scopes: [{ type: 'operation', id: operationId }, { type: 'team', id: teamId }],
 *   data: { from: 'applied' },
 * })
 * ```
 */
export function recordAction(event: H3Event, action: RecordedActionId, input: RecordActionInput = {}): Promise<RecordActionResult> {
  return dispatchRecordedAction(registry, event, action, input, { dev: import.meta.dev })
}

/**
 * Records something the system did, without a signed-in caller: a task, a webhook. The actor is `null` unless given.
 * Pass the request as `event` when there is one (a webhook), so `background` listeners run after the response.
 */
export function recordSystemAction(action: RecordedActionId, input: RecordActionInput & { event?: H3Event } = {}): Promise<RecordActionResult> {
  const { event, ...rest } = input
  return dispatchRecordedAction(registry, event, action, rest, { dev: import.meta.dev, system: true })
}

/**
 * Where staff open a record, for `RecordedActionTarget.path`: the page `page` of `module`'s public runtime config
 * (`runtimeConfig.public.<module>.pages.<page>`, such as `/admin/forms/:id`) with the id filled in, plus `query`.
 * `null` when the app has no such page, so the feed shows the record without a link.
 *
 * ```ts
 * await recordAction(event, 'forms.form.published', {
 *   target: { type: 'form', id: form.id, label: form.name, path: recordPath('forms', 'adminForm', form.id) },
 * })
 * ```
 */
export function recordPath(module: string, page: string, id: string | number, query?: Record<string, string>): string | null {
  const config = useRuntimeConfig().public as Record<string, { pages?: Record<string, string | undefined> } | undefined>
  return fillRecordPath(config[module]?.pages?.[page], id, query)
}
