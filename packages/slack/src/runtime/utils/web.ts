import { SlackAPIError } from 'slack-edge'
import type { AnyHomeTabBlock, AnyMessageBlock, ModalView, SlackAPIClient } from 'slack-edge'
import type { SlackUserProfile } from '../../types'

// The Web API calls behind the server helpers, on a given client, so they work without Nitro (and in tests).

export type SlackMessageInput = {
  /** A channel id. Give this or `user`. */
  channel?: string
  /** A user id: the message goes to the DM with the bot (opened if needed). */
  user?: string
  text: string
  blocks?: AnyMessageBlock[]
  /** Replies in this thread. */
  threadTs?: string
  /** Also shows a thread reply in the channel. */
  broadcast?: boolean
  unfurlLinks?: boolean
}

/** The channel to post in: `channel`, or the DM with `user`. */
export async function slackTargetChannel(client: SlackAPIClient, input: { channel?: string, user?: string }): Promise<string> {
  if (input.channel) return input.channel
  if (!input.user) throw new Error('[@frigear-nu/slack] A message needs a `channel` or a `user`.')
  const opened = await client.conversations.open({ users: input.user })
  const id = opened.channel?.id
  if (!id) throw new Error(`[@frigear-nu/slack] Could not open a DM with ${input.user}.`)
  return id
}

export async function slackPostMessage(client: SlackAPIClient, input: SlackMessageInput): Promise<{ channel: string, ts: string }> {
  const channel = await slackTargetChannel(client, input)
  const response = await client.chat.postMessage({
    channel,
    text: input.text,
    ...(input.blocks ? { blocks: input.blocks } : {}),
    ...(input.threadTs ? { thread_ts: input.threadTs } : {}),
    ...(input.broadcast ? { reply_broadcast: true } : {}),
    ...(input.unfurlLinks !== undefined ? { unfurl_links: input.unfurlLinks } : {}),
  })
  return { channel: response.channel ?? channel, ts: response.ts ?? '' }
}

export async function slackUpdateMessage(client: SlackAPIClient, input: { channel: string, ts: string, text: string, blocks?: AnyMessageBlock[] }): Promise<void> {
  await client.chat.update({ channel: input.channel, ts: input.ts, text: input.text, ...(input.blocks ? { blocks: input.blocks } : {}) })
}

export async function slackDeleteMessage(client: SlackAPIClient, input: { channel: string, ts: string }): Promise<void> {
  await client.chat.delete({ channel: input.channel, ts: input.ts })
}

export async function slackPostEphemeral(client: SlackAPIClient, input: { channel: string, user: string, text: string, blocks?: AnyMessageBlock[], threadTs?: string }): Promise<void> {
  await client.chat.postEphemeral({
    channel: input.channel,
    user: input.user,
    text: input.text,
    ...(input.blocks ? { blocks: input.blocks } : {}),
    ...(input.threadTs ? { thread_ts: input.threadTs } : {}),
  })
}

export async function slackOpenModal(client: SlackAPIClient, triggerId: string, view: ModalView): Promise<{ viewId: string | null }> {
  const response = await client.views.open({ trigger_id: triggerId, view })
  return { viewId: response.view?.id ?? null }
}

export async function slackPushModal(client: SlackAPIClient, triggerId: string, view: ModalView): Promise<{ viewId: string | null }> {
  const response = await client.views.push({ trigger_id: triggerId, view })
  return { viewId: response.view?.id ?? null }
}

export async function slackUpdateModal(client: SlackAPIClient, input: { viewId?: string, externalId?: string, hash?: string, view: ModalView }): Promise<void> {
  if (!input.viewId && !input.externalId) throw new Error('[@frigear-nu/slack] updateSlackModal needs a `viewId` or an `externalId`.')
  await client.views.update({
    view: input.view,
    ...(input.viewId ? { view_id: input.viewId } : { external_id: input.externalId }),
    ...(input.hash ? { hash: input.hash } : {}),
  })
}

export async function slackPublishHome(client: SlackAPIClient, userId: string, blocks: AnyHomeTabBlock[]): Promise<void> {
  await client.views.publish({ user_id: userId, view: { type: 'home', blocks } })
}

type RawUser = {
  id?: string
  team_id?: string
  name?: string
  real_name?: string
  deleted?: boolean
  is_bot?: boolean
  is_admin?: boolean
  is_email_confirmed?: boolean
  tz?: string
  profile?: { display_name?: string, real_name?: string, email?: string, image_72?: string }
}

/** A Slack user as a `SlackUserProfile`. The email only when Slack says it is confirmed (or does not say). */
export function toSlackUserProfile(user: RawUser): SlackUserProfile {
  const email = user.profile?.email && user.is_email_confirmed !== false ? user.profile.email.toLowerCase() : null
  return {
    id: user.id ?? '',
    teamId: user.team_id ?? null,
    name: user.name ?? null,
    realName: user.real_name ?? user.profile?.real_name ?? null,
    displayName: user.profile?.display_name || null,
    email,
    isBot: !!user.is_bot,
    isAdmin: !!user.is_admin,
    deleted: !!user.deleted,
    tz: user.tz ?? null,
    image: user.profile?.image_72 ?? null,
  }
}

/**
 * The scope(s) a failed Web API call lacked (`missing_scope`, with Slack's `needed`), or `null` for any other error.
 * A call to `users.info` without `users:read` gives `'users:read'`.
 */
export function slackMissingScope(error: unknown): string | null {
  if (!(error instanceof SlackAPIError) || error.error !== 'missing_scope') return null
  const needed = (error.result as { needed?: unknown }).needed
  return typeof needed === 'string' && needed ? needed : 'unknown'
}

export async function slackUserInfo(client: SlackAPIClient, userId: string): Promise<SlackUserProfile | null> {
  try {
    const response = await client.users.info({ user: userId })
    return response.user ? toSlackUserProfile(response.user as RawUser) : null
  }
  catch (error) {
    if (error instanceof SlackAPIError && error.error === 'user_not_found') return null
    throw error
  }
}

export async function slackUserByEmail(client: SlackAPIClient, email: string): Promise<SlackUserProfile | null> {
  try {
    const response = await client.users.lookupByEmail({ email })
    return response.user ? toSlackUserProfile(response.user as RawUser) : null
  }
  catch (error) {
    if (error instanceof SlackAPIError && error.error === 'users_not_found') return null
    throw error
  }
}

/**
 * Replies through a `response_url` (valid for 30 minutes, 5 uses). Only Slack's `https://hooks.slack.com` URLs (and
 * GovSlack's) are accepted, so a URL from elsewhere cannot make the server call it.
 */
export async function slackRespond(responseUrl: string, message: { text: string, blocks?: AnyMessageBlock[], responseType?: 'ephemeral' | 'in_channel', replaceOriginal?: boolean, deleteOriginal?: boolean }, fetcher: typeof fetch = fetch): Promise<void> {
  const url = URL.parse(responseUrl)
  if (!url || !['https://hooks.slack.com', 'https://hooks.slack-gov.com'].includes(url.origin) || url.username || url.password) {
    throw new Error('[@frigear-nu/slack] Not a Slack response_url.')
  }
  const response = await fetcher(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      text: message.text,
      ...(message.blocks ? { blocks: message.blocks } : {}),
      ...(message.responseType ? { response_type: message.responseType } : {}),
      ...(message.replaceOriginal !== undefined ? { replace_original: message.replaceOriginal } : {}),
      ...(message.deleteOriginal ? { delete_original: true } : {}),
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`[@frigear-nu/slack] The response_url answered HTTP ${response.status}.`)
}
