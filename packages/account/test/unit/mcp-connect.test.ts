import { describe, expect, it } from 'vitest'
import { mcpConnectTabs } from '../../src/runtime/app/utils/mcp-connect'

const t = (_key: string, fallback: string, params: Record<string, string | number> = {}) =>
  Object.entries(params).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), fallback)
const url = 'https://example.org/agents'

describe('mcpConnectTabs (the Connect to MCP card)', () => {
  it('with OAuth, lists every client with the URL to add and sign in to, no token', () => {
    const tabs = mcpConnectTabs({ url, oauth: true, token: 'fnu_secret', t })
    expect(tabs.map(tab => tab.value)).toEqual(['claude', 'chatgpt', 'claude-code', 'vscode', 'cursor'])
    expect(tabs.find(tab => tab.value === 'claude')!.code).toBe(url)
    expect(tabs.find(tab => tab.value === 'chatgpt')!.code).toBe(url)
    expect(JSON.parse(tabs.find(tab => tab.value === 'cursor')!.code)).toEqual({ mcpServers: { frigear: { url } } })
    expect(JSON.parse(tabs.find(tab => tab.value === 'vscode')!.extraCode!)).toEqual({ servers: { frigear: { type: 'http', url } } })
    for (const tab of tabs.filter(tab => tab.value !== 'claude-code')) {
      expect(`${tab.code}${tab.extraCode ?? ''}`).not.toContain('fnu_secret')
    }
  })

  it('with OAuth, has Claude Code sign in with /mcp and keeps the API token command as the alternative', () => {
    const tab = mcpConnectTabs({ url, oauth: true, token: 'fnu_secret', t }).find(tab => tab.value === 'claude-code')!
    expect(tab.code).toBe(`claude mcp add --transport http frigear ${url}`)
    expect(tab.steps).toContain('/mcp')
    expect(tab.extraCode).toBe(`claude mcp add --transport http frigear ${url} --header "Authorization: Bearer fnu_secret"`)
  })

  it('without OAuth, lists only clients that send the API token as a header', () => {
    const tabs = mcpConnectTabs({ url, oauth: false, token: '<your-api-token>', t })
    expect(tabs.map(tab => tab.value)).toEqual(['claude-code', 'vscode', 'cursor', 'other'])
    expect(tabs[0]!.code).toContain('--header "Authorization: Bearer <your-api-token>"')
    expect(JSON.parse(tabs[1]!.code).servers.frigear.headers).toEqual({ Authorization: 'Bearer <your-api-token>' })
    expect(JSON.parse(tabs[2]!.code).mcpServers.frigear).toEqual({ url, headers: { Authorization: 'Bearer <your-api-token>' } })
  })
})
