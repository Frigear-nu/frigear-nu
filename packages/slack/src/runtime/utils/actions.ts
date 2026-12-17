import type { BlockElementAction, BlockElementActions } from 'slack-edge'

/** What `slackActionValue` reads: an action payload (`payload` of a `defineSlackAction` handler). */
export type SlackActionPayload = { actions?: readonly BlockElementAction[] } | null | undefined

/** The first action of a payload as the union of slack-edge's element actions, so `type` narrows it. */
function firstAction(payload: SlackActionPayload): BlockElementActions | null {
  return (payload?.actions?.[0] as BlockElementActions | undefined) ?? null
}

/**
 * Every value of the first action, as a list: a button's `value`, the selected option(s) of a select, radio buttons,
 * checkboxes or overflow menu, the selected user(s), channel(s) or conversation(s), a date or a text input's value.
 * Empty when nothing is selected.
 */
export function slackActionValues(payload: SlackActionPayload): string[] {
  const action = firstAction(payload)
  if (!action) return []
  switch (action.type) {
    case 'button':
    case 'plain_text_input':
      return action.value ? [action.value] : []
    case 'static_select':
    case 'external_select':
    case 'overflow':
    case 'radio_buttons':
      return action.selected_option?.value ? [action.selected_option.value] : []
    case 'multi_static_select':
    case 'multi_external_select':
    case 'checkboxes':
      return (action.selected_options ?? []).flatMap(option => option.value ? [option.value] : [])
    case 'users_select':
      return action.selected_user ? [action.selected_user] : []
    case 'multi_users_select':
      return action.selected_users ?? []
    case 'channels_select':
      return action.selected_channel ? [action.selected_channel] : []
    case 'multi_channels_select':
      return action.selected_channels ?? []
    case 'conversations_select':
      return action.selected_conversation ? [action.selected_conversation] : []
    case 'multi_conversations_select':
      return action.selected_conversations ?? []
    case 'datepicker':
      return action.selected_date ? [action.selected_date] : []
  }
  // Elements slack-edge has no type for (timepicker, datetimepicker, ...): the common fields.
  const other = action as { value?: unknown, selected_time?: unknown, selected_date_time?: unknown }
  const value = other.value ?? other.selected_time ?? other.selected_date_time
  return typeof value === 'string' || typeof value === 'number' ? [String(value)] : []
}

/**
 * The value of the first action: a button's `value`, the selected option of a select, radio buttons or overflow menu,
 * the selected user, channel or conversation, a date or a text input's value. For a multi-select or checkboxes, the
 * first selected one (`slackActionValues` gives them all). `null` when there is none.
 *
 * ```ts
 * export default defineSlackAction({
 *   actionId: 'task_done',
 *   async handler({ payload }) {
 *     const taskId = slackActionValue(payload)
 *   },
 * })
 * ```
 */
export function slackActionValue(payload: SlackActionPayload): string | null {
  return slackActionValues(payload)[0] ?? null
}
