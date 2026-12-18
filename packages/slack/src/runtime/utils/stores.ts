import { AuthorizeError, SlackAPIClient } from 'slack-edge'
import type { Authorize, AuthorizeResult, Installation, InstallationStore, InstallationStoreQuery, SlackOAuthEnv, StateStore } from 'slack-edge'
import { bytesToBase64Url } from '@frigear-nu/module-kit/crypto'
import type { SlackStorage } from './delivery'

// ---------------------------------------------------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------------------------------------------------

type AuthTest = (token: string) => Promise<Omit<AuthorizeResult, 'botToken' | 'userToken' | 'userScopes'>>

/** `auth.test` through slack-edge's client: who a bot token belongs to, and its scopes. */
export const slackAuthTest: AuthTest = async (token) => {
  const response = await new SlackAPIClient(token).auth.test()
  const scopes = response.headers.get('x-oauth-scopes') ?? ''
  return {
    enterpriseId: response.enterprise_id,
    teamId: response.team_id,
    team: response.team,
    url: response.url,
    botId: response.bot_id ?? '',
    botUserId: response.user_id ?? '',
    userId: response.user_id,
    user: response.user,
    botScopes: scopes ? scopes.split(',') : [],
  }
}

const authorized = new Map<string, Promise<AuthorizeResult>>()

/**
 * Who a bot token is, cached per isolate: slack-edge's own single-workspace authorize calls `auth.test` on every
 * request. A failed lookup is not cached. Throws slack-edge's `AuthorizeError`.
 */
export async function authorizeSlackToken(token: string, authTest: AuthTest = slackAuthTest): Promise<AuthorizeResult> {
  let result = authorized.get(token)
  if (!result) {
    result = authTest(token).then(found => ({ ...found, botToken: token }))
    authorized.set(token, result)
    result.catch(() => authorized.delete(token))
  }
  try {
    return await result
  }
  catch (error) {
    throw new AuthorizeError(`auth.test failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Forgets a token (revoked, uninstalled). */
export function forgetSlackToken(token: string | undefined): void {
  if (token) authorized.delete(token)
}

// ---------------------------------------------------------------------------------------------------------------------
// Installations (OAuth mode)
// ---------------------------------------------------------------------------------------------------------------------

const part = (value: string | undefined) => (value || '-').replace(/[^\w-]/g, '_')

/** The storage key of a workspace's installations. An org-wide install has no team. */
export function slackInstallationKey(query: InstallationStoreQuery): string {
  return `installations:${part(query.enterpriseId)}:${query.isEnterpriseInstall ? '-' : part(query.teamId)}`
}

/** The query of an installation: the workspace (or org) it is for. */
export const slackInstallationQuery = (installation: Installation): InstallationStoreQuery => ({
  enterpriseId: installation.enterprise_id,
  teamId: installation.team_id,
  isEnterpriseInstall: installation.is_enterprise_install,
  userId: installation.user_id,
})

const asInstallation = (value: unknown): Installation | undefined =>
  value && typeof value === 'object' && typeof (value as { app_id?: unknown }).app_id === 'string' ? value as Installation : undefined

/**
 * slack-edge's `InstallationStore` on Nitro storage, keyed by enterprise and team: one bot installation per workspace
 * (or per org for an org-wide install) and one per installing user with a user token.
 */
export function createSlackInstallationStore<E extends SlackOAuthEnv>(storage: SlackStorage, authTest?: AuthTest): InstallationStore<E> {
  const findBot = async (query: InstallationStoreQuery) => {
    const own = asInstallation(await storage.getItem(`${slackInstallationKey(query)}:bot`))
    if (own || !query.enterpriseId || query.isEnterpriseInstall) return own
    // A workspace of an org where the app was installed org-wide.
    return asInstallation(await storage.getItem(`${slackInstallationKey({ ...query, isEnterpriseInstall: true })}:bot`))
  }
  const findUser = async (query: InstallationStoreQuery) =>
    query.userId ? asInstallation(await storage.getItem(`${slackInstallationKey(query)}:user:${part(query.userId)}`)) : undefined

  return {
    async save(installation) {
      const key = slackInstallationKey(slackInstallationQuery(installation))
      if (installation.bot_token) await storage.setItem(`${key}:bot`, installation)
      if (installation.user_token) await storage.setItem(`${key}:user:${part(installation.user_id)}`, installation)
    },
    findBotInstallation: findBot,
    findUserInstallation: findUser,
    async deleteBotInstallation(query) {
      forgetSlackToken((await findBot(query))?.bot_token)
      await storage.removeItem(`${slackInstallationKey(query)}:bot`)
    },
    async deleteUserInstallation(query) {
      if (query.userId) await storage.removeItem(`${slackInstallationKey(query)}:user:${part(query.userId)}`)
    },
    async deleteAll(query) {
      const key = slackInstallationKey(query)
      forgetSlackToken((await findBot(query))?.bot_token)
      for (const stored of await storage.getKeys(key)) {
        if (stored === `${key}:bot` || stored.startsWith(`${key}:user:`)) await storage.removeItem(stored)
      }
    },
    toAuthorize(): Authorize<E> {
      return async (request) => {
        const { enterpriseId, teamId, isEnterpriseInstall, userId } = request.context
        const installation = await findBot({ enterpriseId, teamId, isEnterpriseInstall })
        if (!installation?.bot_token) throw new AuthorizeError(`No installation for team ${teamId ?? '-'} (enterprise ${enterpriseId ?? '-'}).`)
        const result = await authorizeSlackToken(installation.bot_token, authTest)
        const user = userId ? await findUser({ enterpriseId, teamId, isEnterpriseInstall, userId }) : undefined
        return {
          ...result,
          ...(user?.user_token ? { userToken: user.user_token, userScopes: user.user_scopes } : {}),
        }
      }
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// OAuth state
// ---------------------------------------------------------------------------------------------------------------------

export const SLACK_STATE_TTL_SECONDS = 10 * 60

/** slack-edge's `StateStore` on Nitro storage: one-time states that expire after 10 minutes. */
export function createSlackStateStore(storage: SlackStorage, now: () => number = Date.now): StateStore {
  return {
    async issueNewState() {
      const state = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(24)))
      await storage.setItem(`states:${state}`, now(), { ttl: SLACK_STATE_TTL_SECONDS })
      return state
    },
    async consume(state) {
      if (!state || !/^[\w-]{16,64}$/.test(state)) return false
      const key = `states:${state}`
      const issued = await storage.getItem(key)
      await storage.removeItem(key)
      return typeof issued === 'number' && now() - issued < SLACK_STATE_TTL_SECONDS * 1000
    },
  }
}

/** Marks a link token's nonce as used. `false` when it was used before. */
export async function consumeSlackLinkNonce(storage: SlackStorage, nonce: string, ttlSeconds: number): Promise<boolean> {
  const key = `link-nonces:${part(nonce)}`
  if (await storage.getItem(key)) return false
  await storage.setItem(key, Date.now(), { ttl: ttlSeconds })
  return true
}
