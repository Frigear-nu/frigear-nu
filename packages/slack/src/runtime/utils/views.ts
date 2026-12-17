import type { ViewStateValue } from 'slack-edge'

/** A submitted value: text, one id or option value, or a list of them. `null` when empty. */
export type SlackViewValue = string | number | string[] | null

type ViewWithState = { state?: { values?: Record<string, Record<string, ViewStateValue>> } }

function readValue(value: ViewStateValue): SlackViewValue {
  if (value.value !== undefined) return value.value ?? null
  if (value.selected_option) return value.selected_option.value
  if (value.selected_options) return value.selected_options.map(item => item.value)
  if (value.selected_users) return value.selected_users
  if (value.selected_channels) return value.selected_channels
  if (value.selected_conversations) return value.selected_conversations
  if (value.selected_user !== undefined) return value.selected_user ?? null
  if (value.selected_channel !== undefined) return value.selected_channel ?? null
  if (value.selected_conversation !== undefined) return value.selected_conversation ?? null
  if (value.selected_date !== undefined) return value.selected_date ?? null
  if (value.selected_time !== undefined) return value.selected_time ?? null
  if (value.selected_date_time !== undefined) return value.selected_date_time ?? null
  if (value.files) return value.files.map(file => file.id)
  return null
}

/**
 * The submitted values of a modal, flat: `{ blockId: value }`. A block with several elements gives one key per
 * element: `blockId.actionId`.
 *
 * ```ts
 * const { name, day } = slackViewValues(payload.view)
 * ```
 */
export function slackViewValues(view: ViewWithState | null | undefined): Record<string, SlackViewValue> {
  const values: Record<string, SlackViewValue> = {}
  for (const [blockId, actions] of Object.entries(view?.state?.values ?? {})) {
    const entries = Object.entries(actions)
    if (entries.length === 1) values[blockId] = readValue(entries[0]![1])
    else for (const [actionId, value] of entries) values[`${blockId}.${actionId}`] = readValue(value)
  }
  return values
}

/**
 * The ack of a modal submission that keeps the modal open and shows an error under each named input block:
 *
 * ```ts
 * ack: async ({ payload }) => !slackViewValues(payload.view).name ? slackViewErrors({ name: 'Enter a name' }) : undefined
 * ```
 */
export function slackViewErrors(errors: Record<string, string>): { response_action: 'errors', errors: Record<string, string> } {
  return { response_action: 'errors', errors }
}

const METADATA_LIMIT = 3000

/** Typed JSON in a view's `private_metadata` (Slack allows 3000 characters). */
export const slackViewMetadata = {
  encode<T>(data: T): string {
    const text = JSON.stringify(data)
    if (text.length > METADATA_LIMIT) throw new Error(`[@frigear-nu/slack] private_metadata is ${text.length} characters, Slack allows ${METADATA_LIMIT}.`)
    return text
  },
  /** The decoded metadata of a view (or its text), or `null` when it is empty or not JSON. */
  decode<T = unknown>(view: { private_metadata?: string } | string | null | undefined): T | null {
    const text = typeof view === 'string' ? view : view?.private_metadata
    if (!text) return null
    try {
      return JSON.parse(text) as T
    }
    catch {
      return null
    }
  },
}
