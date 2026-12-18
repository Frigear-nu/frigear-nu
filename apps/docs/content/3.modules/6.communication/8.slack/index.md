---
title: Slack
description: A Slack bot from files in server/slack, with slash commands, events, buttons and modals, an App Home, account linking and a generated app manifest.
navigation:
  title: Overview
---

Slack turns the app into a Slack bot. Each handler is a file in `server/slack/`. The module checks Slack's signature on
every request, answers within Slack's three seconds and runs the slow part afterwards, so it runs on Cloudflare
Workers. It builds the Slack app manifest from the handlers, ships an App Home, and links Slack users to app users. The
package is `@frigear-nu/slack`, built on [slack-edge](https://github.com/slack-edge/slack-edge) `1.3`.

- [Handlers](/modules/communication/slack/handlers): commands, events, actions, views, shortcuts, messages, options,
  middleware and the assistant.
- [Modals and App Home](/modules/communication/slack/modals) and a [Multi-step flow](/modules/communication/slack/multi-step-flow).
- [Server API](/modules/communication/slack/server): send messages, open modals, find users, from any server code.
- [Accounts and workspaces](/modules/communication/slack/accounts): linking, and one workspace or many.
- [Recipes](/modules/communication/slack/recipes), [Testing](/modules/communication/slack/testing) and
  [Use from a module](/modules/communication/slack/modules).

:module-runtime{server}

::note
**Installed for you:** `@frigear-nu/module-kit`.

**Optional:** [Auth](/modules/identity/auth) and `@nuxthub/core` with `hub.db` for account linking. Without either,
linking is off and the build says so once.
::

## Quick setup

::steps

### Install Slack

```bash
pnpm add @frigear-nu/slack
```

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  modules: ['@frigear-nu/slack'],
  slack: {
    manifest: { name: 'My app', description: 'Tasks and help from Slack.' },
  },
})
```

### Write a command

```ts [server/slack/commands/hello.ts]
export default defineSlackCommand({
  command: '/hello',
  description: 'Say hello',
  async handler({ context, args }) {
    await context.respond({ text: `Hello ${slackText.escape(args.raw) || 'there'}!` })
  },
})
```

### Create the Slack app

Start a public HTTPS tunnel to `pnpm dev` (for example `cloudflared tunnel --url http://localhost:3000`) and set
`NUXT_SLACK_APP_URL` to its address. Open `/api/slack/manifest?format=yaml` and paste it into
[api.slack.com/apps](https://api.slack.com/apps) under **Create New App**, **From a manifest**.

After adding a command, an event or a scope, paste the manifest again under **App Manifest** in the Slack app's
settings, and reinstall if Slack asks (the scopes changed).

### Set the secrets

Install the app into your workspace and copy its secrets:

```bash [.env]
NUXT_SLACK_SIGNING_SECRET=...   # Basic Information, Signing Secret
NUXT_SLACK_BOT_TOKEN=xoxb-...   # OAuth & Permissions, Bot User OAuth Token
NUXT_SLACK_APP_URL=https://app.example.org
```

For many workspaces, set `NUXT_SLACK_CLIENT_ID` and `NUXT_SLACK_CLIENT_SECRET` instead of the bot token: see
[One workspace or many](/modules/communication/slack/accounts#one-workspace-or-many).

### Mount the storage

Installations, OAuth state, event retries and link tokens are kept in Nitro storage under `slack` (the `storage`
option). Unmounted, they live in memory and are lost on the next deploy or Worker isolate. In production, mount a
lasting driver:

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  nitro: {
    storage: { slack: { driver: 'cloudflare-kv-binding', binding: 'KV' } },
  },
})
```

### Generate the migration

With Auth and `hub.db`, links are stored in the `slack_user_links` table:

```bash
pnpm db:generate
```

::

::warning
Set `NUXT_SLACK_APP_URL` in production. Without it the module uses each request's address and never trusts
`X-Forwarded-*`, so behind a proxy the Connect links and manifest URLs point at the wrong host.
::

## Scopes

The manifest asks for the scopes the module and the handlers need:

| Scope | When |
| --- | --- |
| `chat:write` | Always. |
| `im:write` | Always: DMs (`sendSlackMessage({ user })`, `sendSlackToUser`, the linking DM) are opened with `conversations.open`. |
| `commands` | A command or a shortcut. |
| `users:read` | Account linking, a user resolver (`defineSlackUserResolver`) or `userEmails`. |
| `users:read.email` | `slack.manifest.userEmails: true`. |
| Each event's scope | A `defineSlackEvent` (`reaction_added` adds `reactions:read`). |
| `channels:history`, `im:history`, ... | Each place a message handler listens. |
| `assistant:write`, `im:history` | An assistant (`defineSlackAssistant`). |

Anything else your code calls needs its scope under `slack.manifest.scopes`
(`manifest: { scopes: ['chat:write.public'], userEmails: true }`):

| You use | Add |
| --- | --- |
| `getSlackUser` without linking or a resolver | `users:read` |
| A profile's email, `findSlackUserByEmail`, an email-matching resolver | `userEmails: true` |
| Posting in a public channel the bot has not joined | `chat:write.public` |
| `context.client.conversations.*` history or replies | `channels:history`, `groups:history` (private) |

## How a request flows

Every request from Slack goes to `POST /api/slack/events`:

1. Without `NUXT_SLACK_SIGNING_SECRET` (and a bot token or OAuth credentials) the route answers 501. An unsigned
   request, or one signed more than five minutes ago, gets 401 and runs nothing.
2. A retry of an event already taken (`x-slack-retry-num`) is answered 200 and skipped, for an hour.
3. The handler's **`ack`** runs and its return value is the HTTP response. Slack shows the user an error after three
   seconds.
4. The handler's **`handler`** runs after the response: in `waitUntil` on Cloudflare Workers (or Nitro's
   `event.waitUntil`), otherwise awaited before answering.
5. An event no handler takes is answered 200, so Slack does not retry it.

### `ack` or `handler`

Put the work in `handler` unless the answer has to be in the HTTP response. Without an `ack`, the request gets an empty
200. Events and messages have no `ack`.

| Use `ack` to | Example |
| --- | --- |
| Show a command's first answer right away | `ack: () => ({ response_type: 'ephemeral', text: 'Working on it…' })` |
| Keep a modal open with errors | `ack: ({ payload }) => slackViewErrors({ name: 'Enter a name' })` |
| Change the modal on submit | `ack: () => ({ response_action: 'update', view })`, or `'push'`, or `{ response_action: 'clear' }` |

Keep `ack` quick: no slow queries or calls to other services. `handler` has no Slack deadline, but the platform still
bounds it (Cloudflare Workers keeps `waitUntil` going for 30 seconds). Hand longer jobs to a queue.

### When a handler fails

- A `handler` that throws is logged, and the user gets the `error` text (`slack.defaults.text.error`), visible only to
  them: through the `response_url` when there is one, else as an ephemeral message.
- A command's `ack` that throws answers with the same `error` text.
- Any other `ack` that throws makes Slack show its own error.

## Built-in handlers

| Option (`slack.defaults`) | What it does | Replaced by |
| --- | --- | --- |
| `appHome` | The Home tab: a greeting, the link status with Connect or Disconnect, and the commands. | Your own `app_home_opened` handler. |
| `help` | A `help` subcommand on every command with subcommands, and `help` in its usage hint. | A `help` subcommand you define. |
| `linking` | Account linking: the buttons and `/api/slack/link`. | Your own `slack_link_connect` / `slack_link_disconnect` actions. |
| `uninstall` | Fires `slack:uninstalled` on `app_uninstalled` and on `tokens_revoked` (for the bot token). | Your own handler for the event. |

Every option defaults to `true`. A handler of yours for the same command, event or `action_id` replaces the built-in
one (your own `app_uninstalled` handler means `slack:uninstalled` no longer fires for it).

Override the English texts under `slack.defaults.text`, for example
`text: { error: 'That did not work. Try again in a minute.' }`:

| Key | Used in |
| --- | --- |
| `homeGreeting`, `homeLinked`, `homeNotLinked`, `homeLinkingOff`, `connect`, `disconnect`, `commandsTitle`, `noCommands` | The App Home. `homeLinkingOff` (empty by default) shows when linking is off. |
| `helpTitle`, `unknownSubcommand` | The generated help. `{subcommand}` is what the user typed. |
| `linkedMessage`, `unlinkedMessage` | The DM after connecting, and the ephemeral note after disconnecting. |
| `linkConfirmPage`, `linkConfirmButton`, `linkDonePage`, `linkExpiredPage` | The connect pages. `{slackUser}` and `{team}` on the confirm page. |
| `error` | What a user sees when a handler fails. |

`{name}` is the manifest's `name`, `{user}` a mention of the reader.

## Hooks

```ts [server/plugins/slack.ts]
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('slack:installed', async ({ teamId, enterpriseId, installation }) => {})
})
```

| Hook | Context | When |
| --- | --- | --- |
| `slack:installed` | `{ installation, teamId?, enterpriseId? }` | OAuth mode: the app was installed into a workspace or an org. |
| `slack:uninstalled` | `{ reason: 'app_uninstalled' \| 'tokens_revoked', teamId?, enterpriseId? }` | The app was removed, or its bot token revoked (the `uninstall` default). |
| `slack:linked` | `{ teamId, enterpriseId?, slackUserId, userId }` | A link was stored: the connect flow or `linkSlackUser`. |
| `slack:unlinked` | `{ teamId, enterpriseId?, slackUserId, userId }` | A link was removed: Disconnect or `unlinkSlackUser`. |

[Recipes](/modules/communication/slack/recipes#daily-digest-to-every-workspace) keeps a workspaces table with the first
two.

## Manifest

`GET /api/slack/manifest` returns the manifest as JSON, or YAML with `?format=yaml`. It is served in development, or
always with `slack.manifestRoute: true`, and holds no secrets.

It holds every command, shortcut and event, interactivity (and the options load URL) when needed, the assistant, the
scopes above, `app_uninstalled` and `tokens_revoked`, and in OAuth mode the redirect URL. The Home tab is on with an
`app_home_opened` handler (the built-in counts); the Messages tab is writable only with a message handler or an
assistant.

It fails with a 500 listing the problems when an event has no known scope (give `scopes` on its `defineSlackEvent`)
or a command is defined twice.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `routeBase` | `'/api/slack'` | Where the routes live. |
| `handlersDir` | `'server/slack'` | The handler folder in each layer. |
| `manifest` | `{}` | `name`, `displayName`, `description`, `backgroundColor`, extra `scopes` and `userScopes`, `userEmails` (asks for `users:read.email`), `homeTab`, `messagesTab`, `messagesTabWritable`. |
| `manifestRoute` | in development | Serve `GET <routeBase>/manifest`. |
| `storage` | `'slack'` | The Nitro storage base. |
| `defaults` | all on | The built-in handlers and their `text` (see [Built-in handlers](#built-in-handlers)). |

| Environment | What it is |
| --- | --- |
| `NUXT_SLACK_SIGNING_SECRET` | Checks that requests come from Slack. Required. |
| `NUXT_SLACK_BOT_TOKEN` | One workspace's bot token. |
| `NUXT_SLACK_CLIENT_ID`, `NUXT_SLACK_CLIENT_SECRET` | OAuth mode, for many workspaces. |
| `NUXT_SLACK_STATE_SECRET` | Signs link tokens. Defaults to the signing secret. |
| `NUXT_SLACK_APP_URL` | The public address, for the manifest and the Connect links. |

| Route | What it does |
| --- | --- |
| `POST <routeBase>/events` | Every request from Slack. |
| `GET <routeBase>/install`, `GET <routeBase>/oauth_redirect` | OAuth mode: Add to Slack, and its return. |
| `GET`, `POST <routeBase>/link` | Account linking: the confirm page. |
| `GET <routeBase>/manifest` | The manifest. |

Slack is not one of [Notify](/modules/communication/notify)'s `notifyUser` channels (Notify takes no channels from
other modules). Call [`sendSlackToUser`](/modules/communication/slack/server#messages) next to it.
