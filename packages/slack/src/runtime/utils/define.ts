import type { SupportedEventType } from 'slack-edge'
import type {
  SlackActionDefinition,
  SlackActionHandler,
  SlackCommandDefinition,
  SlackCommandHandler,
  SlackEventDefinition,
  SlackEventHandler,
  SlackHandler,
  SlackHandlerKind,
  SlackMessageDefinition,
  SlackMessageHandler,
  SlackShortcutDefinition,
  SlackShortcutHandler,
  SlackViewDefinition,
  SlackViewHandler,
} from '../../types'

/**
 * A slash command. The default export of a file in `server/slack/**`:
 *
 * ```ts
 * export default defineSlackCommand({
 *   command: '/ping',
 *   description: 'Check the bot is alive',
 *   async handler({ context, payload }) {
 *     await context.respond({ text: `Pong <@${context.userId}>! ${payload.text}` })
 *   },
 * })
 * ```
 */
export function defineSlackCommand(definition: SlackCommandDefinition): SlackCommandHandler {
  if (!definition.command?.startsWith('/')) {
    throw new Error(`[@frigear-nu/slack] A slash command starts with "/": got ${JSON.stringify(definition.command)}.`)
  }
  return { ...definition, kind: 'command' }
}

/** An Events API event (`app_home_opened`, `app_mention`, `reaction_added`, ...). */
export function defineSlackEvent<T extends SupportedEventType>(definition: SlackEventDefinition<T>): SlackEventHandler {
  return { ...definition, kind: 'event' } as unknown as SlackEventHandler
}

/** A Block Kit action (a button, a select...), by `action_id`. */
export function defineSlackAction(definition: SlackActionDefinition): SlackActionHandler {
  return { ...definition, kind: 'action' }
}

/** A modal's submission and close, by `callback_id`. */
export function defineSlackView(definition: SlackViewDefinition): SlackViewHandler {
  return { ...definition, kind: 'view' }
}

/** A global or message shortcut, by `callback_id`. */
export function defineSlackShortcut(definition: SlackShortcutDefinition): SlackShortcutHandler {
  return { ...definition, kind: 'shortcut' }
}

/** Messages in channels or DMs, optionally matching a pattern. */
export function defineSlackMessage(definition: SlackMessageDefinition): SlackMessageHandler {
  return { ...definition, kind: 'message' }
}

const KINDS: readonly SlackHandlerKind[] = ['command', 'event', 'action', 'view', 'shortcut', 'message']

/** Whether a value is a `defineSlack*` result. */
export function isSlackHandler(value: unknown): value is SlackHandler {
  if (!value || typeof value !== 'object') return false
  const kind = (value as { kind?: unknown }).kind
  return typeof kind === 'string' && (KINDS as readonly string[]).includes(kind)
}

/**
 * The key a handler claims: two handlers with the same key compete, and a host or module handler replaces a built-in
 * one with the same key. `null` for handlers that never replace one another (patterns, messages).
 */
export function slackHandlerKey(handler: SlackHandler): string | null {
  switch (handler.kind) {
    case 'command': return `command:${handler.command}`
    case 'event': return `event:${handler.event}`
    case 'action': return typeof handler.actionId === 'string' ? `action:${handler.actionId}` : null
    case 'view': return typeof handler.callbackId === 'string' ? `view:${handler.callbackId}` : null
    case 'shortcut': return `shortcut:${handler.callbackId}`
    case 'message': return null
  }
}
