import type { SupportedEventType } from 'slack-edge'
import type {
  SlackActionDefinition,
  SlackActionHandler,
  SlackAssistantDefinition,
  SlackAssistantHandler,
  SlackCommandDefinition,
  SlackCommandHandler,
  SlackEventDefinition,
  SlackEventHandler,
  SlackHandler,
  SlackHandlerKind,
  SlackMessageDefinition,
  SlackMessageHandler,
  SlackMiddlewareDefinition,
  SlackMiddlewareHandler,
  SlackOptionsDefinition,
  SlackOptionsHandler,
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

/**
 * The options of an external select (a `block_suggestion` request), by `action_id`. Its `ack` answers within 3 seconds:
 *
 * ```ts
 * export default defineSlackOptions({
 *   actionId: 'pick_project',
 *   ack: async ({ payload }) => ({
 *     options: (await searchProjects(payload.value)).map(project => ({ text: { type: 'plain_text', text: project.name }, value: String(project.id) })),
 *   }),
 * })
 * ```
 */
export function defineSlackOptions(definition: SlackOptionsDefinition): SlackOptionsHandler {
  return { ...definition, kind: 'options' }
}

/**
 * Middleware for every request: `stage: 'afterAuthorize'` (the default, with `context.client`) or `'beforeAuthorize'`.
 * Return a response to stop the request; return nothing to go on.
 */
export function defineSlackMiddleware(definition: SlackMiddlewareDefinition): SlackMiddlewareHandler {
  return { ...definition, kind: 'middleware' } as SlackMiddlewareHandler
}

/** The app's AI assistant (Slack's "Agents & AI Apps"): its threads' start, context changes and user messages. One per app. */
export function defineSlackAssistant(definition: SlackAssistantDefinition): SlackAssistantHandler {
  return { ...definition, kind: 'assistant' }
}

const KINDS: readonly SlackHandlerKind[] = ['command', 'event', 'action', 'view', 'shortcut', 'message', 'options', 'middleware', 'assistant']

/** Whether a value is a `defineSlack*` result. */
export function isSlackHandler(value: unknown): value is SlackHandler {
  if (!value || typeof value !== 'object') return false
  const kind = (value as { kind?: unknown }).kind
  return typeof kind === 'string' && (KINDS as readonly string[]).includes(kind)
}

/**
 * The key a handler claims: two handlers with the same key compete, and a host or module handler replaces a built-in
 * one with the same key. `null` for handlers that never replace one another (patterns, messages, middleware).
 */
export function slackHandlerKey(handler: SlackHandler): string | null {
  switch (handler.kind) {
    case 'command': return `command:${handler.command}`
    case 'event': return `event:${handler.event}`
    case 'action': return typeof handler.actionId === 'string' ? `action:${handler.actionId}` : null
    case 'view': return typeof handler.callbackId === 'string' ? `view:${handler.callbackId}` : null
    case 'shortcut': return `shortcut:${handler.callbackId}`
    case 'options': return typeof handler.actionId === 'string' ? `options:${handler.actionId}` : null
    case 'assistant': return 'assistant'
    case 'message':
    case 'middleware': return null
  }
}
