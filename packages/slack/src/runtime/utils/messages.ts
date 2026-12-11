import { isPostedMessageEvent } from 'slack-edge'

/** The fields of a message event the checks read. */
export type SlackMessageLike = {
  type?: string
  subtype?: string
  channel?: string
  channel_type?: string
  thread_ts?: string
  ts?: string
  bot_id?: string
  bot_profile?: unknown
}

/** Whether a message was sent in a direct message with the bot. */
export const isSlackDirectMessage = (message: SlackMessageLike): boolean =>
  message.channel_type === 'im' || (typeof message.channel === 'string' && message.channel.startsWith('D'))

/** Whether a message is a reply in a thread (not the thread's first message). */
export const isSlackThreadReply = (message: SlackMessageLike): boolean =>
  typeof message.thread_ts === 'string' && message.thread_ts !== message.ts

/** Whether a bot (this one or another) sent a message. */
export const isSlackBotMessage = (message: SlackMessageLike): boolean =>
  message.subtype === 'bot_message' || typeof message.bot_id === 'string' || !!message.bot_profile

/** Whether a message event is a newly posted message (not an edit, a deletion or a join), from slack-edge. */
export const isSlackPostedMessage = isPostedMessageEvent
