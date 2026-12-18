import { describe, expect, it } from 'vitest'
import { slackBlocks } from '../../src/runtime/utils/blocks'
import { slackText } from '../../src/runtime/utils/text'
import { isSlackBotMessage, isSlackDirectMessage, isSlackPostedMessage, isSlackThreadReply } from '../../src/runtime/utils/messages'

describe('slackText', () => {
  it('escapes &, < and >', () => {
    expect(slackText.escape('<@U1> & <!channel>')).toBe('&lt;@U1&gt; &amp; &lt;!channel&gt;')
  })

  it('formats mentions, channels and links without letting input break out', () => {
    expect(slackText.mention('U123')).toBe('<@U123>')
    expect(slackText.channel('C1')).toBe('<#C1>')
    expect(slackText.link('https://example.com/a?b=1&c', 'Go > there|now')).toBe('<https://example.com/a?b=1&amp;c|Go &gt; there¦now>')
    expect(slackText.link('javascript:alert(1)', 'x')).toBe('x')
    expect(slackText.link('https://example.com')).toBe('<https://example.com>')
  })

  it('formats dates from Date, ms and seconds', () => {
    const date = new Date('2026-07-01T12:00:00Z')
    const expected = `<!date^${date.getTime() / 1000}^{date_short_pretty} {time}|2026-07-01T12:00:00.000Z>`
    expect(slackText.date(date)).toBe(expected)
    expect(slackText.date(date.getTime())).toBe(expected)
    expect(slackText.date(date.getTime() / 1000)).toBe(expected)
    expect(slackText.date(date, '{date}', 'July 1')).toBe(`<!date^${date.getTime() / 1000}^{date}|July 1>`)
  })

  it('formats bold and code safely', () => {
    expect(slackText.bold('a<b')).toBe('*a&lt;b*')
    expect(slackText.code('a`b')).toBe('`aˋb`')
  })
})

describe('slackBlocks', () => {
  it('builds sections, headers, dividers and context', () => {
    expect(slackBlocks.section('*Hi*')).toEqual({ type: 'section', text: { type: 'mrkdwn', text: '*Hi*' } })
    expect(slackBlocks.section({ fields: ['a', 'b'], blockId: 'x' })).toEqual({
      type: 'section', fields: [{ type: 'mrkdwn', text: 'a' }, { type: 'mrkdwn', text: 'b' }], block_id: 'x',
    })
    expect(slackBlocks.header('Title')).toEqual({ type: 'header', text: { type: 'plain_text', text: 'Title', emoji: true } })
    expect(slackBlocks.divider()).toEqual({ type: 'divider' })
    expect(slackBlocks.context('a', 'b').elements).toHaveLength(2)
  })

  it('builds buttons, selects and actions', () => {
    const button = slackBlocks.button({ text: 'Go', actionId: 'go', value: '1', style: 'primary' })
    expect(button).toEqual({ type: 'button', text: { type: 'plain_text', text: 'Go', emoji: true }, action_id: 'go', value: '1', style: 'primary' })
    const select = slackBlocks.select({ actionId: 'pick', options: ['a', { text: 'Bee', value: 'b' }], initial: 'b', placeholder: 'Pick' })
    expect(select.options).toEqual([
      { text: { type: 'plain_text', text: 'a', emoji: true }, value: 'a' },
      { text: { type: 'plain_text', text: 'Bee', emoji: true }, value: 'b' },
    ])
    expect(select.initial_option?.value).toBe('b')
    expect(slackBlocks.actions([button], 'row')).toEqual({ type: 'actions', elements: [button], block_id: 'row' })
  })

  it('builds inputs, modals and home views', () => {
    const input = slackBlocks.input({ label: 'Name', blockId: 'name', multiline: true, optional: true })
    expect(input).toMatchObject({ type: 'input', block_id: 'name', optional: true, element: { type: 'plain_text_input', action_id: 'name', multiline: true } })
    const modal = slackBlocks.modal({ title: 'Edit', blocks: [input], callbackId: 'edit', submit: 'Save', privateMetadata: '{}' })
    expect(modal).toMatchObject({ type: 'modal', callback_id: 'edit', submit: { text: 'Save' }, private_metadata: '{}' })
    expect(slackBlocks.home([slackBlocks.divider()])).toEqual({ type: 'home', blocks: [{ type: 'divider' }] })
  })
})

describe('message checks', () => {
  it('recognises DMs, thread replies and bot messages', () => {
    expect(isSlackDirectMessage({ channel: 'D123' })).toBe(true)
    expect(isSlackDirectMessage({ channel: 'C123', channel_type: 'im' })).toBe(true)
    expect(isSlackDirectMessage({ channel: 'C123', channel_type: 'channel' })).toBe(false)
    expect(isSlackThreadReply({ ts: '2', thread_ts: '1' })).toBe(true)
    expect(isSlackThreadReply({ ts: '1', thread_ts: '1' })).toBe(false)
    expect(isSlackThreadReply({ ts: '1' })).toBe(false)
    expect(isSlackBotMessage({ subtype: 'bot_message' })).toBe(true)
    expect(isSlackBotMessage({ bot_id: 'B1' })).toBe(true)
    expect(isSlackBotMessage({})).toBe(false)
    expect(isSlackPostedMessage({ type: 'message' })).toBe(true)
    expect(isSlackPostedMessage({ type: 'message', subtype: 'message_changed' })).toBe(false)
  })
})
