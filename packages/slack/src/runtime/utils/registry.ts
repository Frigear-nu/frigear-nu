import type { SlackApp, SlackEdgeAppEnv, SlackOAuthApp, SlackOAuthEnv } from 'slack-edge'
import type { SlackUserResolver } from '../../types'

/** The slack-edge app as handlers see it: a `SlackApp`, or a `SlackOAuthApp` in OAuth mode. */
export type SlackEdgeApp = SlackApp<SlackEdgeAppEnv> | SlackOAuthApp<SlackOAuthEnv>

export type SlackAppCallback = (app: SlackEdgeApp) => void

const callbacks: SlackAppCallback[] = []
let resolver: SlackUserResolver | undefined

/**
 * Runs `fn` with the slack-edge app once it is built (once per isolate, after the handlers): the escape hatch for what
 * the `defineSlack*` helpers do not cover (middleware, options requests, assistant threads). Call it from a Nitro
 * plugin:
 *
 * ```ts
 * export default defineNitroPlugin(() => {
 *   onSlackApp(app => app.options('pick_team', async () => ({ options: [] })))
 * })
 * ```
 */
export function onSlackApp(fn: SlackAppCallback): void {
  callbacks.push(fn)
}

/** The callbacks registered with `onSlackApp`. Internal. */
export function getSlackAppCallbacks(): readonly SlackAppCallback[] {
  return callbacks
}

/**
 * Sets how a Slack user maps to an app user when no account link is stored (`resolveSlackActor`). Without one, only
 * stored links count. Call it from a Nitro plugin; the last call wins.
 *
 * ```ts
 * export default defineNitroPlugin(() => {
 *   defineSlackUserResolver(async ({ email }) => email ? (await findUserByVerifiedEmail(email))?.id : null)
 * })
 * ```
 */
export function defineSlackUserResolver(fn: SlackUserResolver): SlackUserResolver {
  resolver = fn
  return fn
}

/** The resolver set with `defineSlackUserResolver`. Internal. */
export function getSlackUserResolver(): SlackUserResolver | undefined {
  return resolver
}
