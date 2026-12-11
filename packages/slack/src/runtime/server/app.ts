import { SlackApp, SlackOAuthApp } from 'slack-edge'
import type { Authorize, InstallationStore, SlackEdgeAppEnv, SlackOAuthEnv } from 'slack-edge'
import { handlers as registry } from '#slack/handlers'
import { linkStore } from '#slack/links'
import type { SlackHandler, SlackLinkStore, SlackRuntimeConfig } from '../../types'
import { defineSlackAction, defineSlackEvent } from '../utils/define'
import { SLACK_LINK_CONNECT_ACTION, SLACK_LINK_DISCONNECT_ACTION, buildSlackHomeBlocks, slackTemplate } from '../utils/defaults'
import type { SlackStorage } from '../utils/delivery'
import { installSlackHandlers, resolveSlackRegistry } from '../utils/install'
import type { SlackAppRegistrar } from '../utils/install'
import { createSlackLinkToken } from '../utils/link-token'
import { getSlackAppCallbacks } from '../utils/registry'
import type { SlackEdgeApp } from '../utils/registry'
import { buildSlackManifest } from '../utils/manifest'
import { authorizeSlackToken, createSlackInstallationStore, createSlackStateStore } from '../utils/stores'

/** The module's runtime config. */
export const useSlackConfig = (): SlackRuntimeConfig => useRuntimeConfig().slack as SlackRuntimeConfig

/** Whether OAuth mode (many workspaces) is on: a client id and secret are set. */
export const isSlackOAuth = (config: SlackRuntimeConfig = useSlackConfig()) => !!(config.clientId && config.clientSecret)

/** The module's Nitro storage (installations, OAuth state, retries, link nonces). */
export const useSlackStorage = (config: SlackRuntimeConfig = useSlackConfig()): SlackStorage =>
  useStorage(config.storage || 'slack') as unknown as SlackStorage

/** The account link store, when linking is on. */
export const useSlackLinkStore = (config: SlackRuntimeConfig = useSlackConfig()): SlackLinkStore | null =>
  config.linking && config.defaults.linking ? linkStore : null

/** The secret that signs link tokens. */
export const slackLinkSecret = (config: SlackRuntimeConfig = useSlackConfig()) => config.stateSecret || config.signingSecret

let installationStore: { key: string, store: InstallationStore<SlackOAuthEnv> } | undefined

/** The OAuth installation store (per isolate). */
export function useSlackInstallationStore(config: SlackRuntimeConfig = useSlackConfig()): InstallationStore<SlackOAuthEnv> {
  const key = config.storage
  if (installationStore?.key !== key) installationStore = { key, store: createSlackInstallationStore(useSlackStorage(config)) }
  return installationStore.store
}

const registered = () => resolveSlackRegistry(registry)

/** The commands the app has, for the help and the App Home: registered ones and the built-in ones. */
const registeredCommands = () => registered().map(entry => entry.handler).flatMap(handler => handler.kind === 'command' ? [handler] : [])

/** The connect URL of the App Home's button for a Slack user. */
async function connectUrl(origin: string, config: SlackRuntimeConfig, input: { teamId: string, slackUserId: string, enterpriseId?: string }) {
  const secret = slackLinkSecret(config)
  if (!secret || !origin) return null
  const token = await createSlackLinkToken(secret, input)
  return `${origin}${config.routeBase}/link?token=${encodeURIComponent(token)}`
}

type HomeClient = { views: { publish: (params: { user_id: string, view: { type: 'home', blocks: ReturnType<typeof buildSlackHomeBlocks> } }) => Promise<unknown> } }

/** Publishes the built-in App Home for a user. */
export async function publishSlackDefaultHome(client: HomeClient, input: { userId: string, teamId?: string, enterpriseId?: string, origin: string }) {
  const config = useSlackConfig()
  const links = useSlackLinkStore(config)
  const team = input.teamId ?? input.enterpriseId ?? '-'
  const link = links
    ? {
        linked: !!(await links.find(team, input.userId)),
        connectUrl: await connectUrl(input.origin, config, { teamId: team, slackUserId: input.userId, enterpriseId: input.enterpriseId }),
      }
    : null
  const blocks = buildSlackHomeBlocks({
    userId: input.userId,
    appName: config.manifest.name || 'App',
    text: config.text,
    commands: registeredCommands(),
    link,
    help: config.defaults.help,
  })
  await client.views.publish({ user_id: input.userId, view: { type: 'home', blocks } })
}

/** The built-in handlers that are on. `origin` is where link URLs point. */
export function slackDefaultHandlers(config: SlackRuntimeConfig, origin: string): SlackHandler[] {
  const defaults: SlackHandler[] = []
  if (config.defaults.appHome) {
    defaults.push(defineSlackEvent({
      event: 'app_home_opened',
      async handler({ context, payload }) {
        if (payload.tab && payload.tab !== 'home') return
        await publishSlackDefaultHome(context.client, { userId: payload.user, teamId: context.teamId, enterpriseId: context.enterpriseId, origin })
      },
    }))
  }
  if (useSlackLinkStore(config)) {
    // The connect button opens a URL; Slack still sends the click, which only needs an ack.
    defaults.push(defineSlackAction({ actionId: SLACK_LINK_CONNECT_ACTION }))
    defaults.push(defineSlackAction({
      actionId: SLACK_LINK_DISCONNECT_ACTION,
      async handler({ context }) {
        const userId = context.actorUserId ?? context.userId
        if (!userId) return
        const team = context.teamId ?? context.enterpriseId ?? '-'
        const links = useSlackLinkStore(config)!
        const existing = await links.find(team, userId)
        if (await links.remove(team, userId)) {
          await useNitroApp().hooks.callHook('slack:unlinked', { teamId: team, enterpriseId: context.enterpriseId, slackUserId: userId, userId: existing?.userId ?? 0 })
        }
        if (config.defaults.appHome) await publishSlackDefaultHome(context.client, { userId, teamId: context.teamId, enterpriseId: context.enterpriseId, origin })
        const text = slackTemplate(config.text.unlinkedMessage, { name: config.manifest.name || 'App' })
        if (text && context.channelId) await context.client.chat.postEphemeral({ channel: context.channelId, user: userId, text }).catch(() => undefined)
      },
    }))
  }
  if (config.defaults.uninstall) {
    defaults.push(defineSlackEvent({
      event: 'app_uninstalled',
      async handler({ body }) {
        await useNitroApp().hooks.callHook('slack:uninstalled', { teamId: body.team_id, enterpriseId: body.enterprise_id, reason: 'app_uninstalled' })
      },
    }))
    defaults.push(defineSlackEvent({
      event: 'tokens_revoked',
      async handler({ body, payload }) {
        if (!payload.tokens.bot?.length) return
        await useNitroApp().hooks.callHook('slack:uninstalled', { teamId: body.team_id, enterpriseId: body.enterprise_id, reason: 'tokens_revoked' })
      },
    }))
  }
  return defaults
}

/** A registrar that registers nothing: lists what would be installed, for the manifest. */
const listing: SlackAppRegistrar = { command: () => undefined, event: () => undefined, action: () => undefined, view: () => undefined, shortcut: () => undefined, message: () => undefined }

/** Every handler the app answers with (registered, then the built-in ones not replaced). */
export function listSlackHandlers(config: SlackRuntimeConfig = useSlackConfig()): SlackHandler[] {
  return installSlackHandlers(listing, registered(), slackDefaultHandlers(config, ''), { text: config.text, help: config.defaults.help })
}

/** The manifest of this app, for `origin`. */
export function slackManifestFor(origin: string, config: SlackRuntimeConfig = useSlackConfig()) {
  return buildSlackManifest({
    handlers: listSlackHandlers(config),
    options: config.manifest,
    appUrl: config.appUrl || origin,
    routeBase: config.routeBase,
    oauth: isSlackOAuth(config),
    help: config.defaults.help,
  })
}

let cached: { key: string, app: SlackEdgeApp } | undefined

/**
 * The slack-edge app, built once per isolate (and again only if its secrets change): a `SlackOAuthApp` in OAuth mode,
 * else a `SlackApp` with the bot token. Every handler is registered, then the built-in ones, then `onSlackApp` runs.
 * `origin` is the public origin when `appUrl` is not set.
 */
export function useSlackApp(origin: string): SlackEdgeApp {
  const config = useSlackConfig()
  const oauth = isSlackOAuth(config)
  const base = config.appUrl || origin
  const key = [config.signingSecret, config.botToken, config.clientId, config.clientSecret, base].join('\n')
  if (cached?.key === key) return cached.app

  const routes = { events: `${config.routeBase}/events`, oauth: { start: `${config.routeBase}/install`, callback: `${config.routeBase}/oauth_redirect` } }
  let app: SlackEdgeApp
  if (oauth) {
    const manifest = slackManifestFor(base, config)
    const env: SlackOAuthEnv = {
      SLACK_SIGNING_SECRET: config.signingSecret,
      SLACK_CLIENT_ID: config.clientId,
      SLACK_CLIENT_SECRET: config.clientSecret,
      SLACK_BOT_SCOPES: manifest.oauth_config.scopes.bot.join(','),
      ...(manifest.oauth_config.scopes.user ? { SLACK_USER_SCOPES: manifest.oauth_config.scopes.user.join(',') } : {}),
      SLACK_REDIRECT_URI: `${base}${routes.oauth.callback}`,
    }
    app = new SlackOAuthApp<SlackOAuthEnv>({
      env,
      installationStore: useSlackInstallationStore(config),
      stateStore: createSlackStateStore(useSlackStorage(config)),
      routes,
      authorizeErrorHandler: async ({ error }) => {
        console.warn(`[@frigear-nu/slack] ${error.message}`)
        return new Response('', { status: 401 })
      },
      oauth: {
        afterInstallation: async ({ installation }) => {
          await useNitroApp().hooks.callHook('slack:installed', { installation, teamId: installation.team_id, enterpriseId: installation.enterprise_id })
        },
      },
    })
  }
  else {
    const env: SlackEdgeAppEnv = { SLACK_SIGNING_SECRET: config.signingSecret, SLACK_BOT_TOKEN: config.botToken }
    const authorize: Authorize<SlackEdgeAppEnv> = async () => authorizeSlackToken(config.botToken)
    app = new SlackApp({
      env,
      authorize,
      authorizeErrorHandler: async ({ error }) => {
        console.warn(`[@frigear-nu/slack] ${error.message}`)
        return new Response('', { status: 401 })
      },
    })
  }

  installSlackHandlers(app as unknown as SlackAppRegistrar, registered(), slackDefaultHandlers(config, base), { text: config.text, help: config.defaults.help })
  for (const callback of getSlackAppCallbacks()) callback(app)
  cached = { key, app }
  return app
}
