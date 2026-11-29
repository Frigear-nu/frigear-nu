// The "Connect to MCP" instructions of the API tokens page, one tab per client.

type Translate = (key: string, fallback: string, params?: Record<string, string | number>) => string

export interface McpConnectTab {
  label: string
  value: string
  steps: string
  code: string
  extraSteps?: string
  extraCode?: string
}

export interface McpConnectOptions {
  /** The absolute MCP URL, e.g. `https://example.org/mcp`. */
  url: string
  /** Whether clients sign in with OAuth there (`runtimeConfig.public.mcpModules.oauth`). */
  oauth: boolean
  /** The API token to fill in, or a placeholder. */
  token: string
  /** `useModuleT('account.apiTokens')`. */
  t: Translate
}

/** The name the snippets give the server in the client. */
export const MCP_SERVER_NAME = 'frigear'

const json = (value: unknown) => JSON.stringify(value, null, 2)

/**
 * The tabs of the connect card. With OAuth every client adds the URL and signs the user in (Claude Code keeps the API
 * token as an alternative); without it only clients that can send an `Authorization` header are listed, with the token.
 */
export function mcpConnectTabs({ url, oauth, token, t }: McpConnectOptions): McpConnectTab[] {
  const bearer = `Bearer ${token}`
  const tokenCommand = `claude mcp add --transport http ${MCP_SERVER_NAME} ${url} --header "Authorization: ${bearer}"`

  if (!oauth) {
    return [
      {
        label: 'Claude Code',
        value: 'claude-code',
        steps: t('connect.token.claudeCode', 'Claude Code: run this command with an API token from this page.'),
        code: tokenCommand,
      },
      {
        label: 'VS Code',
        value: 'vscode',
        steps: t('connect.token.vscode', 'VS Code: add this to .vscode/mcp.json, with an API token from this page.'),
        code: json({ servers: { [MCP_SERVER_NAME]: { type: 'http', url, headers: { Authorization: bearer } } } }),
      },
      {
        label: 'Cursor',
        value: 'cursor',
        steps: t('connect.token.cursor', 'Cursor: add this to .cursor/mcp.json (or ~/.cursor/mcp.json), with an API token from this page.'),
        code: json({ mcpServers: { [MCP_SERVER_NAME]: { url, headers: { Authorization: bearer } } } }),
      },
      {
        label: t('connect.token.otherLabel', 'Other clients'),
        value: 'other',
        steps: t('connect.token.other', 'Other clients: connect to the URL below and send an API token from this page as the header "Authorization: Bearer <token>".'),
        code: url,
      },
    ]
  }

  return [
    {
      label: 'Claude',
      value: 'claude',
      steps: t('connect.claude.steps', 'Claude.ai and Claude Desktop: open Settings → Connectors → Add custom connector, paste the URL below, then choose Connect and sign in. No token needed.'),
      code: url,
    },
    {
      label: 'ChatGPT',
      value: 'chatgpt',
      steps: t('connect.chatgpt.steps', 'ChatGPT: turn on Developer mode under Settings → Apps & Connectors → Advanced settings, then create a connector with the URL below and OAuth authentication, and sign in. No token needed.'),
      code: url,
    },
    {
      label: 'Claude Code',
      value: 'claude-code',
      steps: t('connect.claudeCode.steps', 'Claude Code: run this command, then run /mcp in Claude Code, pick {name} and choose Authenticate to sign in.', { name: MCP_SERVER_NAME }),
      code: `claude mcp add --transport http ${MCP_SERVER_NAME} ${url}`,
      extraSteps: t('connect.claudeCode.token', 'Or use an API token from this page instead of signing in:'),
      extraCode: tokenCommand,
    },
    {
      label: 'VS Code',
      value: 'vscode',
      steps: t('connect.vscode.steps', 'VS Code: run MCP: Add Server, choose HTTP and paste the URL below, then sign in when VS Code asks.'),
      code: url,
      extraSteps: t('connect.vscode.file', 'Or add it to .vscode/mcp.json:'),
      extraCode: json({ servers: { [MCP_SERVER_NAME]: { type: 'http', url } } }),
    },
    {
      label: 'Cursor',
      value: 'cursor',
      steps: t('connect.cursor.steps', 'Cursor: add this to .cursor/mcp.json (or ~/.cursor/mcp.json), then choose Login next to {name} under Settings → MCP.', { name: MCP_SERVER_NAME }),
      code: json({ mcpServers: { [MCP_SERVER_NAME]: { url } } }),
    },
  ]
}
