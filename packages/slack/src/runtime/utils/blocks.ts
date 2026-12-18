import type {
  ActionsBlock,
  AnyHomeTabBlock,
  AnyModalBlock,
  Button,
  ContextBlock,
  DividerBlock,
  HeaderBlock,
  HomeTabView,
  ModalView,
  PlainTextInput,
  SectionBlock,
  StaticSelect,
  ViewInputBlock,
} from 'slack-edge'

type ActionsElement = ActionsBlock['elements'][number]
type SectionAccessory = NonNullable<SectionBlock['accessory']>
type InputElement = ViewInputBlock['element']

const plain = (text: string) => ({ type: 'plain_text' as const, text, emoji: true })
const mrkdwn = (text: string) => ({ type: 'mrkdwn' as const, text })

/** An option of a select: `{ text, value }`, or a string used as both. */
export type SlackOptionInput = string | { text: string, value: string }
const option = (input: SlackOptionInput) => typeof input === 'string'
  ? { text: plain(input), value: input }
  : { text: plain(input.text), value: input.value }

/**
 * Block Kit builders: plain, typed objects for the common blocks, no dependency.
 *
 * ```ts
 * await context.respond({ text: 'Shifts', blocks: [
 *   slackBlocks.header('Your shifts'),
 *   slackBlocks.section('*Bar* · Friday 18:00'),
 *   slackBlocks.actions([slackBlocks.button({ text: 'Swap', actionId: 'shift_swap', value: '42' })]),
 * ] })
 * ```
 */
export const slackBlocks = {
  /** A section of mrkdwn text, with an optional accessory (a button, a select) and two-column fields. */
  section(input: string | { text?: string, fields?: string[], accessory?: SectionAccessory, blockId?: string }): SectionBlock {
    const value = typeof input === 'string' ? { text: input } : input
    return {
      type: 'section',
      ...(value.text !== undefined ? { text: mrkdwn(value.text) } : {}),
      ...(value.fields?.length ? { fields: value.fields.map(mrkdwn) } : {}),
      ...(value.accessory ? { accessory: value.accessory } : {}),
      ...(value.blockId ? { block_id: value.blockId } : {}),
    } as SectionBlock
  },
  header(text: string): HeaderBlock {
    return { type: 'header', text: plain(text) }
  },
  divider(): DividerBlock {
    return { type: 'divider' }
  },
  /** Small grey mrkdwn lines. */
  context(...texts: string[]): ContextBlock {
    return { type: 'context', elements: texts.map(mrkdwn) }
  },
  actions(elements: ActionsElement[], blockId?: string): ActionsBlock {
    return { type: 'actions', elements, ...(blockId ? { block_id: blockId } : {}) }
  },
  /** A button. With `url` it opens the link (Slack still sends the action, so ack it). */
  button(input: { text: string, actionId: string, value?: string, url?: string, style?: 'primary' | 'danger' }): Button {
    return {
      type: 'button',
      text: plain(input.text),
      action_id: input.actionId,
      ...(input.value !== undefined ? { value: input.value } : {}),
      ...(input.url ? { url: input.url } : {}),
      ...(input.style ? { style: input.style } : {}),
    }
  },
  /** A static select. */
  select(input: { actionId: string, options: SlackOptionInput[], placeholder?: string, initial?: string }): StaticSelect {
    const options = input.options.map(option)
    const initial = input.initial === undefined ? undefined : options.find(item => item.value === input.initial)
    return {
      type: 'static_select',
      action_id: input.actionId,
      options,
      ...(input.placeholder ? { placeholder: plain(input.placeholder) } : {}),
      ...(initial ? { initial_option: initial } : {}),
    }
  },
  /**
   * An input block of a modal. The element defaults to a text field (`multiline` for a text area) whose `action_id` is
   * `actionId` (default: the block id), so `slackViewValues` reads it as `values[blockId]`.
   */
  input(input: { label: string, blockId: string, actionId?: string, element?: InputElement, optional?: boolean, hint?: string, multiline?: boolean, initial?: string, placeholder?: string }): ViewInputBlock {
    const element: InputElement = input.element ?? ({
      type: 'plain_text_input',
      action_id: input.actionId ?? input.blockId,
      ...(input.multiline ? { multiline: true } : {}),
      ...(input.initial !== undefined ? { initial_value: input.initial } : {}),
      ...(input.placeholder ? { placeholder: plain(input.placeholder) } : {}),
    } satisfies PlainTextInput)
    return {
      type: 'input',
      block_id: input.blockId,
      label: plain(input.label),
      element,
      ...(input.optional ? { optional: true } : {}),
      ...(input.hint ? { hint: plain(input.hint) } : {}),
    }
  },
  /** A modal view for `openSlackModal`. Slack caps the title at 24 characters. */
  modal(input: { title: string, blocks: AnyModalBlock[], callbackId?: string, submit?: string, close?: string, privateMetadata?: string, notifyOnClose?: boolean }): ModalView {
    return {
      type: 'modal',
      title: plain(input.title),
      blocks: input.blocks,
      ...(input.callbackId ? { callback_id: input.callbackId } : {}),
      ...(input.submit ? { submit: plain(input.submit) } : {}),
      ...(input.close ? { close: plain(input.close) } : {}),
      ...(input.privateMetadata !== undefined ? { private_metadata: input.privateMetadata } : {}),
      ...(input.notifyOnClose ? { notify_on_close: true } : {}),
    }
  },
  /** An App Home view for `publishSlackHome`. */
  home(blocks: AnyHomeTabBlock[], callbackId?: string): HomeTabView {
    return { type: 'home', blocks, ...(callbackId ? { callback_id: callbackId } : {}) }
  },
}
