import { SlackAPIClient } from 'slack-edge'
import type { AnyHomeTabBlock, AnyMessageBlock, ModalView } from 'slack-edge'
import type { H3Event } from 'h3'
import { apiError, notConfigured } from '@frigear-nu/module-kit/server'
import type { SlackActor, SlackTeamRef, SlackUserLink, SlackUserProfile } from '../../../types'
import { isSlackOAuth, useSlackConfig, useSlackInstallationStore, useSlackLinkStore } from '../app'
import { createSlackExecutionContext } from '../../utils/delivery'
import { getSlackUserResolver } from '../../utils/registry'
import {
  slackDeleteMessage,
  slackMissingScope,
  slackOpenModal,
  slackPostEphemeral,
  slackPostMessage,
  slackPublishHome,
  slackPushModal,
  slackRespond,
  slackUpdateMessage,
  slackUpdateModal,
  slackUserByEmail,
  slackUserInfo,
} from '../../utils/web'
import type { SlackMessageInput } from '../../utils/web'

// The account link section and URL for an App Home of your own (they live with the built-in Home).
export { createSlackLinkUrl, slackLinkBlocks } from '../app'
export type { SlackLinkUrlInput } from '../app'

// Server helpers, auto-imported. Every one takes the workspace (`teamId`, and `enterpriseId` for org-wide installs):
// optional with a bot token (single workspace), needed in OAuth mode.

type TeamInput = string | SlackTeamRef | undefined

const teamRef = (team: TeamInput): SlackTeamRef => typeof team === 'string' ? { teamId: team } : team ?? {}

/**
 * The bot's Web API client for a workspace: the installation's token in OAuth mode, else the bot token
 * (`NUXT_SLACK_BOT_TOKEN`). Throws 501 when neither is configured and 404 when the workspace has not installed the app.
 */
export async function useSlackClient(team?: TeamInput): Promise<SlackAPIClient> {
  const config = useSlackConfig()
  const { teamId, enterpriseId } = teamRef(team)
  if (isSlackOAuth(config) && (teamId || enterpriseId)) {
    const installation = await useSlackInstallationStore(config).findBotInstallation({ teamId, enterpriseId, isEnterpriseInstall: !teamId })
    if (!installation?.bot_token) throw apiError(404, 'slack_not_installed', `The Slack app is not installed in ${teamId ?? enterpriseId}.`)
    return new SlackAPIClient(installation.bot_token)
  }
  if (config.botToken) return new SlackAPIClient(config.botToken)
  if (isSlackOAuth(config)) throw apiError(400, 'slack_team_required', 'In OAuth mode, pass the teamId of the workspace.')
  throw notConfigured('Slack is not configured (missing NUXT_SLACK_BOT_TOKEN).')
}

/** Posts a message to a channel, or as a DM to `user`. Returns where it went and its `ts`. */
export async function sendSlackMessage(input: SlackMessageInput & SlackTeamRef): Promise<{ channel: string, ts: string }> {
  return slackPostMessage(await useSlackClient(input), input)
}

export async function updateSlackMessage(input: { channel: string, ts: string, text: string, blocks?: AnyMessageBlock[] } & SlackTeamRef): Promise<void> {
  await slackUpdateMessage(await useSlackClient(input), input)
}

export async function deleteSlackMessage(input: { channel: string, ts: string } & SlackTeamRef): Promise<void> {
  await slackDeleteMessage(await useSlackClient(input), input)
}

/** A message only `user` sees, in `channel`. */
export async function sendSlackEphemeral(input: { channel: string, user: string, text: string, blocks?: AnyMessageBlock[], threadTs?: string } & SlackTeamRef): Promise<void> {
  await slackPostEphemeral(await useSlackClient(input), input)
}

/** Replies through a stored `response_url` (for 30 minutes after the command or action). */
export async function respondSlack(responseUrl: string, message: { text: string, blocks?: AnyMessageBlock[], responseType?: 'ephemeral' | 'in_channel', replaceOriginal?: boolean, deleteOriginal?: boolean }): Promise<void> {
  await slackRespond(responseUrl, message)
}

/** Opens a modal (within 3 seconds of the trigger). */
export async function openSlackModal(triggerId: string, view: ModalView, team?: TeamInput): Promise<{ viewId: string | null }> {
  return slackOpenModal(await useSlackClient(team), triggerId, view)
}

/** Pushes a modal on top of the open one. */
export async function pushSlackModal(triggerId: string, view: ModalView, team?: TeamInput): Promise<{ viewId: string | null }> {
  return slackPushModal(await useSlackClient(team), triggerId, view)
}

export async function updateSlackModal(input: { viewId?: string, externalId?: string, hash?: string, view: ModalView } & SlackTeamRef): Promise<void> {
  await slackUpdateModal(await useSlackClient(input), input)
}

/** Publishes a user's App Home tab. */
export async function publishSlackHome(userId: string, blocks: AnyHomeTabBlock[], team?: TeamInput): Promise<void> {
  await slackPublishHome(await useSlackClient(team), userId, blocks)
}

const PROFILE_TTL_MS = 5 * 60 * 1000
const profiles = new Map<string, { at: number, profile: SlackUserProfile | null }>()

/**
 * A Slack user's profile, cached for 5 minutes per isolate. The email needs the `users:read.email` scope (and
 * `users:read`); `null` for an unknown user.
 */
export async function getSlackUser(userId: string, team?: TeamInput): Promise<SlackUserProfile | null> {
  const ref = teamRef(team)
  const key = `${ref.enterpriseId ?? '-'}:${ref.teamId ?? '-'}:${userId}`
  const hit = profiles.get(key)
  if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit.profile
  const profile = await slackUserInfo(await useSlackClient(ref), userId)
  if (profiles.size > 1000) profiles.clear()
  profiles.set(key, { at: Date.now(), profile })
  return profile
}

/** The Slack user with this email in a workspace (needs `users:read.email`), or `null`. */
export async function findSlackUserByEmail(email: string, team?: TeamInput): Promise<SlackUserProfile | null> {
  return slackUserByEmail(await useSlackClient(team), email)
}

/** The stored link of a Slack user, or `null` (also when linking is off). */
export async function getSlackUserLink(slackUserId: string, team: TeamInput): Promise<SlackUserLink | null> {
  const ref = teamRef(team)
  const links = useSlackLinkStore()
  const teamKey = ref.teamId ?? ref.enterpriseId
  return links && teamKey ? links.find(teamKey, slackUserId) : null
}

/** The Slack accounts an app user linked, in every workspace. Empty when linking is off. */
export async function listSlackUserLinks(userId: number): Promise<SlackUserLink[]> {
  return (await useSlackLinkStore()?.findByUser(userId)) ?? []
}

/**
 * Stores a link between a Slack user and an app user, for flows of your own (Sign in with Slack: `source: 'oidc'`).
 * The built-in connect flow calls it too. Throws 501 when linking is off.
 */
export async function linkSlackUser(input: { teamId: string, slackUserId: string, userId: number, enterpriseId?: string | null, source?: 'link' | 'oidc' }): Promise<void> {
  const links = useSlackLinkStore()
  if (!links) throw notConfigured('Slack account linking is off (it needs @frigear-nu/auth and a database).')
  await links.save({ teamId: input.teamId, slackUserId: input.slackUserId, userId: input.userId, enterpriseId: input.enterpriseId ?? null, source: input.source ?? 'link' })
  await useNitroApp().hooks.callHook('slack:linked', { teamId: input.teamId, enterpriseId: input.enterpriseId ?? undefined, slackUserId: input.slackUserId, userId: input.userId })
}

/** Removes a Slack user's link. `false` when there was none. */
export async function unlinkSlackUser(input: { teamId: string, slackUserId: string }): Promise<boolean> {
  const links = useSlackLinkStore()
  if (!links) return false
  const existing = await links.find(input.teamId, input.slackUserId)
  if (!existing || !await links.remove(input.teamId, input.slackUserId)) return false
  await useNitroApp().hooks.callHook('slack:unlinked', { teamId: input.teamId, enterpriseId: existing.enterpriseId ?? undefined, slackUserId: input.slackUserId, userId: existing.userId })
  return true
}

/**
 * Sends a DM to every Slack account an app user linked (in each workspace). Users without a link are skipped
 * quietly; a failing workspace is logged and does not stop the others. Returns how many DMs went out.
 */
export async function sendSlackToUser(userId: number, message: { text: string, blocks?: AnyMessageBlock[] }): Promise<number> {
  let sent = 0
  for (const link of await listSlackUserLinks(userId)) {
    try {
      await sendSlackMessage({ user: link.slackUserId, teamId: link.teamId, enterpriseId: link.enterpriseId ?? undefined, ...message })
      sent++
    }
    catch (error) {
      console.error(`[@frigear-nu/slack] Could not DM user ${userId} in ${link.teamId}:`, error)
    }
  }
  return sent
}

/** The parts of a handler's context `resolveSlackActor` reads. */
type ActorContext = { userId?: string, actorUserId?: string, teamId?: string, actorTeamId?: string, enterpriseId?: string }

/**
 * Who a Slack user is in the app: the stored account link first, then the resolver set with `defineSlackUserResolver`
 * (which gets the profile and its confirmed email). Pass a handler's `context`, or `{ userId, teamId }`. The app's
 * roles then decide what the user may do.
 *
 * ```ts
 * const actor = await resolveSlackActor(context)
 * if (!actor.userId) return context.respond({ text: 'Connect your account in the app\'s Home tab first.' })
 * ```
 */
export async function resolveSlackActor(context: ActorContext): Promise<SlackActor> {
  const slackUserId = context.actorUserId ?? context.userId
  if (!slackUserId) throw new Error('[@frigear-nu/slack] resolveSlackActor needs a context with a userId.')
  const teamId = context.actorTeamId ?? context.teamId
  const ref = { teamId, enterpriseId: context.enterpriseId }
  const profile = await getSlackUser(slackUserId, ref).catch((error: unknown) => {
    const scope = slackMissingScope(error)
    if (scope) {
      console.warn(`[@frigear-nu/slack] Could not load the Slack profile of ${slackUserId}: the bot token lacks the \`${scope}\` scope. `
        + 'Add it under `slack.manifest.scopes` (or turn on `slack.manifest.userEmails` for `users:read.email`), paste the manifest into Slack again and reinstall the app.')
    }
    else {
      console.warn(`[@frigear-nu/slack] Could not load the Slack profile of ${slackUserId}:`, error instanceof Error ? error.message : error)
    }
    return null
  })
  const actor: SlackActor = {
    slackUserId,
    teamId: teamId ?? null,
    enterpriseId: context.enterpriseId ?? null,
    email: profile?.email ?? null,
    profile,
    userId: null,
    via: null,
  }
  const link = await getSlackUserLink(slackUserId, ref)
  if (link) return { ...actor, userId: link.userId, via: 'link' }
  const resolver = getSlackUserResolver()
  if (resolver && profile && !profile.isBot) {
    const userId = await resolver({ ...ref, slackUserId, profile, email: actor.email })
    if (userId !== null && userId !== undefined) return { ...actor, userId, via: 'resolver' }
  }
  return actor
}

/**
 * Runs work after the response without holding it up: Cloudflare's `waitUntil` on Workers, Nitro's `event.waitUntil`
 * elsewhere, else it is awaited. Errors are logged.
 */
export async function slackDefer(event: H3Event, work: Promise<unknown> | (() => Promise<unknown>)): Promise<void> {
  const context = createSlackExecutionContext(event)
  context.waitUntil(typeof work === 'function' ? work() : work)
  await context.settle()
}
