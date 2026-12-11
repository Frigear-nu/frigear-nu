---
title: Slack
description: A Slack bot from files in server/slack, with slash commands, events, buttons and modals, an App Home, account linking and a generated app manifest.
navigation:
  title: Overview
---

Slack turns the app into a Slack bot. Each handler is a file in `server/slack/`: a slash command, an event, a button,
a modal, a shortcut or a message. The module checks Slack's signature on every request, answers within Slack's three
seconds and runs the slow part afterwards, so it runs on Cloudflare Workers. It also builds the Slack app manifest from
the handlers, ships an App Home, and lets people connect their Slack account to their account in the app.

The package is `@frigear-nu/slack`. It is built on [slack-edge](https://github.com/slack-edge/slack-edge) `1.3`.

## What you get

- **Handler files** in `server/slack/`, written with `defineSlackCommand`, `defineSlackEvent`, `defineSlackAction`,
  `defineSlackView`, `defineSlackShortcut`, `defineSlackMessage`, `defineSlackOptions` (external selects),
  `defineSlackMiddleware` and `defineSlackAssistant` (Slack's AI assistant panel). See
  [Handlers](/modules/communication/slack/handlers).
- **From other modules**: a module ships its own handlers with `registerSlackHandler`, its scopes through
  `moduleDependencies`, and works without Slack too. See [Use from a module](/modules/communication/slack/modules).
- **One URL for Slack**: `POST /api/slack/events` takes events, slash commands, interactivity and options.
- **Subcommands** with a generated `help`, and handler errors that tell the user, only them, that something went wrong.
- **Modals** built with `slackBlocks`, read with `slackViewValues`, validated with `slackViewErrors`, with typed
  `private_metadata` through `slackViewMetadata`. See [Modals and App Home](/modules/communication/slack/modals).
- **Built-in handlers** (each one can be turned off): an App Home with the commands and a Connect button, `help`, and
  clean-up when the app is uninstalled.
- **Account linking** (with Auth and a database): a Slack user connects their account from the App Home, and
  `resolveSlackActor` tells handlers who that user is in the app. See
  [Accounts and workspaces](/modules/communication/slack/accounts).
- **One workspace or many**: a bot token for one workspace, or OAuth with an install page for many.
- **Manifest**: `GET /api/slack/manifest` (development) gives the Slack app manifest, with every command, event and
  scope the handlers need.
- **Server helpers** to send messages, open modals, publish the Home tab and find users, auto-imported. See
  [Server API](/modules/communication/slack/server).
- **Test helpers** in `@frigear-nu/slack/testing`. See [Testing](/modules/communication/slack/testing).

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

Slack has to reach your app over HTTPS, so start a public tunnel to `pnpm dev` (for example `cloudflared tunnel --url
http://localhost:3000`) and set `NUXT_SLACK_APP_URL` to its address. Open `/api/slack/manifest?format=yaml` and paste
it into [api.slack.com/apps](https://api.slack.com/apps) under **Create New App**, **From a manifest**. The URLs in it
point at `NUXT_SLACK_APP_URL`, or at the address you opened it on.

When you add a command, an event or a scope later, open the manifest again and paste it under **App Manifest** in the
Slack app's settings. Slack then asks you to reinstall the app if the scopes changed.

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
option). Without a mount they live in memory and are gone on the next deploy, or on the next Worker isolate. Mount it
on a lasting driver in production, for example Cloudflare KV:

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  nitro: {
    storage: { slack: { driver: 'cloudflare-kv-binding', binding: 'KV' } },
  },
})
```

### Generate the migration

With Auth and `hub.db`, linking stores its links in the `slack_user_links` table:

```bash
pnpm db:generate
```

::

::warning
Set `NUXT_SLACK_APP_URL` in production. Without it the module uses the address of each request, and it never trusts
`X-Forwarded-*` headers, so behind a proxy the Connect links and the manifest URLs would point at the wrong host.
::

## Scopes

The manifest asks for the scopes the module and the handlers need:

| Scope | When |
| --- | --- |
| `chat:write` | Always. |
| `im:write` | Always: DMs (`sendSlackMessage({ user })`, `sendSlackToUser`, the "connected" DM of account linking) are opened with `conversations.open`. |
| `commands` | A command or a shortcut. |
| `users:read` | Account linking, a user resolver (`defineSlackUserResolver`) or `userEmails`: `resolveSlackActor` loads the profile. |
| `users:read.email` | `slack.manifest.userEmails: true`. |
| Each event's scope | A `defineSlackEvent` (`reaction_added` adds `reactions:read`). |
| `channels:history`, `im:history`, ... | Each place a message handler listens. |
| `assistant:write`, `im:history` | An assistant (`defineSlackAssistant`). |

The module cannot see what a user resolver reads, so the profile email is opt-in: turn on `userEmails` for a resolver
that matches by email, or for `findSlackUserByEmail`. Anything else your own code calls needs its scope too, under
`slack.manifest.scopes`:

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  slack: {
    manifest: {
      name: 'My app',
      userEmails: true,
      scopes: ['chat:write.public'],
    },
  },
})
```

| You use | Add |
| --- | --- |
| `getSlackUser` without linking or a resolver | `users:read` |
| A profile's email, `findSlackUserByEmail`, an email-matching user resolver | `userEmails: true` |
| Posting in a public channel the bot has not joined | `chat:write.public` |
| Reading a thread or channel with `context.client.conversations.*` | `channels:history`, `groups:history` (private) |

## How a request flows

Every request from Slack goes to `POST /api/slack/events`:

1. Without `NUXT_SLACK_SIGNING_SECRET` (and a bot token or OAuth credentials) the route answers 501. A request Slack did
   not sign, or signed more than five minutes ago, gets 401 and runs nothing.
2. A retry of an event the app already took (`x-slack-retry-num`) is answered 200 and skipped, for an hour.
3. The handler's **`ack`** runs and its return value is the HTTP response. Slack waits three seconds for it, then shows
   the user an error.
4. The handler's **`handler`** runs after the response is sent: in `waitUntil` on Cloudflare Workers (or Nitro's
   `event.waitUntil`), otherwise awaited before answering.
5. An event no handler takes is still answered 200, so Slack does not retry it.

### `ack` or `handler`

Put the work in `handler` unless the answer has to be in the HTTP response. Without an `ack`, the request is acked
with an empty 200.

| Use `ack` to | Example |
| --- | --- |
| Show a slash command's first answer right away | `ack: () => ({ response_type: 'ephemeral', text: 'Working on it…' })` |
| Keep a modal open with errors | `ack: ({ payload }) => slackViewErrors({ name: 'Enter a name' })` |
| Change the modal on submit | `ack: () => ({ response_action: 'update', view })`, or `'push'`, or `{ response_action: 'clear' }` |

An `ack` must be quick: no slow queries, no calls to other services. `handler` has no deadline from Slack, but work
after the response is still bounded by the platform (Cloudflare Workers keeps `waitUntil` work going for 30 seconds).
For longer jobs, hand the work to a queue.

Events and messages have no `ack`: Slack only needs the 200.

### When a handler fails

- A `handler` that throws is logged, and the user gets the `error` text (`slack.defaults.text.error`), only visible to
  them: through the request's `response_url` when there is one, else as an ephemeral message in the channel.
- A command's `ack` that throws answers with the same `error` text.
- Any other `ack` that throws makes Slack show its own error (for a modal: "We had some trouble connecting").

## Built-in handlers

| Option (`slack.defaults`) | What it does | Replaced by |
| --- | --- | --- |
| `appHome` | The Home tab: a greeting, the link status with a Connect or Disconnect button, and the commands. | Your own `app_home_opened` handler. |
| `help` | A `help` subcommand on every command with subcommands, and `help` in its usage hint. | A `help` subcommand you define. |
| `linking` | Account linking: the buttons and `/api/slack/link`. | Your own `slack_link_connect` / `slack_link_disconnect` actions. |
| `uninstall` | Fires `slack:uninstalled` on `app_uninstalled` and on `tokens_revoked` (for the bot token). | Your own handler for the event. |

Every option defaults to `true`; set it to `false` to turn it off. A handler of yours for the same command, event or
`action_id` replaces the built-in one, so the replacement does the work instead (your own `app_uninstalled` handler
means `slack:uninstalled` no longer fires for it).

The texts come from `slack.defaults.text`, with English fallbacks:

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  slack: {
    defaults: {
      text: {
        homeGreeting: 'Hi {user}, this is {name}.',
        error: 'That did not work. Try again in a minute.',
      },
    },
  },
})
```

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

`GET /api/slack/manifest` returns the Slack app manifest as JSON, and as YAML with `?format=yaml`. It is served in
development, or always with `slack.manifestRoute: true`. It holds no secrets.

It is built from the handlers: every command (with its usage hint), shortcut and event, interactivity when there is an
action, a view, a shortcut or an options handler (with the options load URL for the last), the assistant view and its
events, and the scopes above. It always subscribes to `app_uninstalled` and `tokens_revoked`. The
Home tab is on when there is an `app_home_opened` handler (the built-in one counts). The Messages tab is read-only
unless there is a message handler or an assistant. In OAuth mode it lists the redirect URL.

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
| `GET <routeBase>/manifest` | The manifest (see above). |

[Notify](/modules/communication/notify) has no channel other modules can add to, so Slack is not one of
`notifyUser`'s channels. Use [`sendSlackToUser`](/modules/communication/slack/server#messages) next to it.
