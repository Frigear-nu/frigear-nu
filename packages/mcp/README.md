# @frigear-nu/mcp

A Nuxt module that serves one Model Context Protocol (MCP) endpoint for your app, so an AI agent (Claude, ChatGPT,
VS Code, Cursor, ...) can work in it on a signed-in user's behalf. Other modules contribute tools, resources and
prompts; each one declares a permission and is only listed and callable when the caller's token and roles allow it.
Personal data of other people stays hidden unless the caller holds a `*:pii` permission. Built on
[`@nuxtjs/mcp-toolkit`](https://mcp-toolkit.nuxt.dev) and `@frigear-nu/auth`, which it installs for you.

## Quick Setup

```bash
pnpm add @frigear-nu/mcp
```

`@frigear-nu/events`, `forms`, `oauth-server`, `payments` and `subscriptions` install it as a module dependency, and
`@frigear-nu/users` does when `users.settings.mcp` is on. Each of those adds its tools only when its own
`settings.mcp` is `true` (default `false`):

```ts
export default defineNuxtConfig({
  modules: ['@frigear-nu/mcp'], // only needed when no other module installs it
  mcpModules: { route: '/mcp' }, // not `mcp`: that key belongs to @nuxtjs/mcp-toolkit
  events: { settings: { mcp: true } },
  users: { settings: { mcp: true } },
})
```

| Option | Default | Purpose |
| --- | --- | --- |
| `route` | `/mcp` | The endpoint route (sets the toolkit's `mcp.route`). |
| `oauth` | on with `@frigear-nu/oauth-server` | Sign-in for MCP clients; `false` turns it off. |
| `oauth.requireAuth` | `true` | Answer requests without any credential with `401`. |
| `oauth.authorizationServer` | – | Issuer of an external authorization server; turns OAuth on without `oauth-server`. |
| `oauth.scopes` | the tools' permissions | Scopes clients are told to ask for. |

## Connecting an agent

With `@frigear-nu/oauth-server` installed, give the client `https://<your app>/mcp`: it gets a `401`, signs the user
in and asks for consent (Protected Resource Metadata is served under `/.well-known/oauth-protected-resource`). Without
it, send an API token with the scopes the agent needs as `Authorization: Bearer fnu_…`, for example
`claude mcp add --transport http <name> https://<your app>/mcp --header "Authorization: Bearer fnu_…"`.

## Adding tools from a module

Register a folder laid out like a project's `server/mcp` (`tools/`, `resources/`, `prompts/`, each optional; a
subfolder of `tools/` becomes a group) from your module's `setup()`:

```ts
import { addMcpDefinitions } from '@frigear-nu/mcp/utils'

if (options.settings?.mcp === true) addMcpDefinitions(nuxt, resolver.resolve('./runtime/server/mcp'))
```

Define each entry with the auto-imported `defineScopedMcpTool`, `defineScopedMcpResource` or `defineScopedMcpPrompt`.
Each takes the toolkit's options plus one required `permission`, and its handler gets a context with `event`,
`principal`, `user` and an async `can(permission, record?)`:

```ts
// runtime/server/mcp/tools/admin/list-all-notes.ts
export default defineScopedMcpTool({
  description: 'List every note (staff)',
  permission: 'notes:manage',
  handler: async (_args, ctx) => {
    const allow = await ctx.can('notes:pii')
    const notes = listAllNotes().map(note => redactPii(pick(note, ['id', 'text', 'ownerEmail']), { allow, fields: ['ownerEmail'] }))
    return { notice: piiNotice(allow, 'notes:pii', 'Owner emails'), notes }
  },
})
```

How scopes limit a caller: every listing checks `allows(event, permission)`, so a tool is hidden unless the token's
scopes cover its permission and the user holds it through a role; every call re-checks with `authorize`. A failing
check hides the tool. Definitions not made with the scoped definers, and tools whose input schema cannot become JSON
Schema, are dropped. "My" tools act on `ctx.user` and never take a user id. Every tool call is logged without its
arguments or result.

`@frigear-nu/mcp/utils` also exports `pick`, `redactPii`, `piiNotice`, `permissionTags`, `fromCents`, `toCents`,
`fieldsFromCents`, `currencyDigits` and `MONEY_NOTICE` (amounts are whole currency units next to a currency code).

Full documentation: <https://docs.frigear.dev/modules/features/mcp>.
