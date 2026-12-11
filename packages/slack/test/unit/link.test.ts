import { describe, expect, it } from 'vitest'
import { createSlackLinkToken, SLACK_LINK_TOKEN_TTL_SECONDS, verifySlackLinkToken } from '../../src/runtime/utils/link-token'
import { buildSlackHomeBlocks, buildSlackLinkBlocks, SLACK_DEFAULT_TEXTS, SLACK_LINK_CONNECT_ACTION, SLACK_LINK_DISCONNECT_ACTION, slackTemplate } from '../../src/runtime/utils/defaults'
import { defineSlackCommand } from '../../src/runtime/utils/define'

describe('link tokens', () => {
  it('round-trips the claims, with a nonce and an expiry', async () => {
    const token = await createSlackLinkToken('secret', { teamId: 'T1', slackUserId: 'U1', enterpriseId: 'E1' }, 1_000_000)
    const claims = await verifySlackLinkToken('secret', token, 1_000_000)
    expect(claims).toMatchObject({ teamId: 'T1', slackUserId: 'U1', enterpriseId: 'E1', exp: 1000 + SLACK_LINK_TOKEN_TTL_SECONDS })
    expect(claims?.nonce).toMatch(/^[\w-]{16}$/)
  })

  it('rejects another secret, a changed payload, an expired token and garbage', async () => {
    const token = await createSlackLinkToken('secret', { teamId: 'T1', slackUserId: 'U1' }, 0)
    expect(await verifySlackLinkToken('other', token, 0)).toBeNull()
    const [payload, signature] = token.split('.')
    const forged = Buffer.from(JSON.stringify({ teamId: 'T1', slackUserId: 'U2', nonce: 'x', exp: 9e9 })).toString('base64url')
    expect(await verifySlackLinkToken('secret', `${forged}.${signature}`, 0)).toBeNull()
    expect(await verifySlackLinkToken('secret', `${payload}.${signature}`, (SLACK_LINK_TOKEN_TTL_SECONDS + 1) * 1000)).toBeNull()
    expect(await verifySlackLinkToken('secret', 'a.b.c', 0)).toBeNull()
    expect(await verifySlackLinkToken('secret', null, 0)).toBeNull()
    expect(await verifySlackLinkToken('', token, 0)).toBeNull()
  })
})

describe('built-in App Home', () => {
  const commands = [defineSlackCommand({ command: '/ops', description: 'Ops <stuff>', subcommands: { ping: { handler: () => undefined } } })]
  const base = { userId: 'U1', appName: 'Crew & Co', text: SLACK_DEFAULT_TEXTS, commands }
  const home = (input: typeof base & { link: Parameters<typeof buildSlackLinkBlocks>[0]['link'] }) =>
    buildSlackHomeBlocks({ ...input, linkBlocks: buildSlackLinkBlocks(input) })

  it('shows the connect button when not linked', () => {
    const blocks = home({ ...base, link: { linked: false, connectUrl: 'https://app.test/api/slack/link?token=t' } })
    expect(blocks[0]).toMatchObject({ type: 'section', text: { text: 'Hi <@U1>, welcome to Crew &amp; Co.' } })
    expect(blocks[1]).toMatchObject({ accessory: { action_id: SLACK_LINK_CONNECT_ACTION, url: 'https://app.test/api/slack/link?token=t', style: 'primary' } })
    expect(blocks.at(-1)).toMatchObject({ text: { text: '`/ops [ping|help]` – Ops &lt;stuff&gt;' } })
  })

  it('shows the disconnect button when linked, and nothing about linking when it is off', () => {
    const linked = home({ ...base, link: { linked: true, connectUrl: null } })
    expect(linked[1]).toMatchObject({ accessory: { action_id: SLACK_LINK_DISCONNECT_ACTION } })
    const off = home({ ...base, link: null })
    expect(off.map(block => block.type)).toEqual(['section', 'divider', 'header', 'section'])
  })

  it('says when there are no commands, and fills templates', () => {
    const blocks = home({ ...base, commands: [], link: null })
    expect(blocks.at(-1)).toMatchObject({ type: 'context', elements: [{ text: SLACK_DEFAULT_TEXTS.noCommands }] })
    expect(slackTemplate('{a} {b} {a}', { a: '1' })).toBe('1 {b} 1')
  })

  it('builds the link section alone, for a Home of your own', () => {
    expect(buildSlackLinkBlocks({ ...base, link: { linked: false, connectUrl: 'https://app.test/x' } })).toEqual([
      expect.objectContaining({ accessory: expect.objectContaining({ action_id: SLACK_LINK_CONNECT_ACTION, url: 'https://app.test/x' }) }),
    ])
    expect(buildSlackLinkBlocks({ ...base, link: { linked: false, connectUrl: null } })).toEqual([])
    expect(buildSlackLinkBlocks({ ...base, link: null })).toEqual([])
    expect(buildSlackLinkBlocks({ ...base, text: { ...SLACK_DEFAULT_TEXTS, homeLinkingOff: 'Linking is off in {name}.' }, link: null }))
      .toEqual([expect.objectContaining({ text: expect.objectContaining({ text: 'Linking is off in Crew &amp; Co.' }) })])
  })
})
