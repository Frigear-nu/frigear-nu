import { describe, expect, it } from 'vitest'
import { slackActionValue, slackActionValues } from '../../src/runtime/utils/actions'
import type { BlockElementAction } from '../../src/types'

const base = { block_id: 'b', action_id: 'a', action_ts: '1' }
const payload = (action: Record<string, unknown>) => ({ actions: [{ ...base, ...action } as BlockElementAction] })
const option = (value: string) => ({ text: { type: 'plain_text', text: value }, value })

describe('slackActionValue', () => {
  it('reads a button, a text input and the single selects', () => {
    expect(slackActionValue(payload({ type: 'button', value: '42' }))).toBe('42')
    expect(slackActionValue(payload({ type: 'plain_text_input', value: 'hi' }))).toBe('hi')
    expect(slackActionValue(payload({ type: 'static_select', selected_option: option('day') }))).toBe('day')
    expect(slackActionValue(payload({ type: 'overflow', selected_option: option('edit') }))).toBe('edit')
    expect(slackActionValue(payload({ type: 'radio_buttons', selected_option: option('yes') }))).toBe('yes')
    expect(slackActionValue(payload({ type: 'users_select', selected_user: 'U1' }))).toBe('U1')
    expect(slackActionValue(payload({ type: 'channels_select', selected_channel: 'C1' }))).toBe('C1')
    expect(slackActionValue(payload({ type: 'conversations_select', selected_conversation: 'D1' }))).toBe('D1')
    expect(slackActionValue(payload({ type: 'datepicker', selected_date: '2026-12-24' }))).toBe('2026-12-24')
    expect(slackActionValue(payload({ type: 'timepicker', selected_time: '09:30' }))).toBe('09:30')
  })

  it('reads every selected value of multi-selects and checkboxes', () => {
    expect(slackActionValues(payload({ type: 'checkboxes', selected_options: [option('a'), option('b')] }))).toEqual(['a', 'b'])
    expect(slackActionValue(payload({ type: 'checkboxes', selected_options: [option('a'), option('b')] }))).toBe('a')
    expect(slackActionValues(payload({ type: 'multi_static_select', selected_options: [option('x')] }))).toEqual(['x'])
    expect(slackActionValues(payload({ type: 'multi_users_select', selected_users: ['U1', 'U2'] }))).toEqual(['U1', 'U2'])
    expect(slackActionValues(payload({ type: 'multi_channels_select', selected_channels: ['C1'] }))).toEqual(['C1'])
    expect(slackActionValues(payload({ type: 'multi_conversations_select', selected_conversations: [] }))).toEqual([])
    expect(slackActionValues(payload({ type: 'button', value: 'v' }))).toEqual(['v'])
  })

  it('gives null (or an empty list) when nothing is selected or there is no action', () => {
    expect(slackActionValue(payload({ type: 'radio_buttons', selected_option: null }))).toBeNull()
    expect(slackActionValue(payload({ type: 'datepicker', selected_date: null }))).toBeNull()
    expect(slackActionValue(payload({ type: 'external_select' }))).toBeNull()
    expect(slackActionValue({ actions: [] })).toBeNull()
    expect(slackActionValue(undefined)).toBeNull()
    expect(slackActionValues(null)).toEqual([])
  })
})
