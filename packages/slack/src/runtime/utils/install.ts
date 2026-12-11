import { Assistant } from 'slack-edge'
import type { SlackAppEnv } from 'slack-edge'
import type {
  SlackAssistantHandler,
  SlackCommandHandler,
  SlackCommandRequest,
  SlackDefaultTexts,
  SlackHandler,
  SlackRegistryEntry,
} from '../../types'
import { slackArgs } from './args'
import { isSlackHandler, slackHandlerKey } from './define'
import { slackTemplate } from './defaults'
import { matchSlackSubcommand, slackCommandHelp } from './router'
import { slackText } from './text'

/** A function slack-edge calls with a request. `never` accepts every handler signature. */
type EdgeHandler = (request: never) => Promise<unknown>

/** The registration methods of a slack-edge app, without its generics. */
export type SlackAppRegistrar = {
  command: (pattern: string | RegExp, ack: EdgeHandler, lazy?: EdgeHandler) => unknown
  event: (event: string, lazy: EdgeHandler) => unknown
  action: (constraints: string | RegExp, ack: EdgeHandler, lazy?: EdgeHandler) => unknown
  view: (callbackId: string | RegExp, ack: EdgeHandler, lazy?: EdgeHandler) => unknown
  shortcut: (callbackId: string | RegExp, ack: EdgeHandler, lazy?: EdgeHandler) => unknown
  message: (pattern: string | RegExp | undefined, lazy: EdgeHandler) => unknown
  options: (constraints: string | RegExp, ack: EdgeHandler) => unknown
  beforeAuthorize: (middleware: EdgeHandler) => unknown
  afterAuthorize: (middleware: EdgeHandler) => unknown
  assistant: (assistant: Assistant<SlackAppEnv>) => unknown
}

/** The parts of a request's context the error report reads. */
type ReportableRequest = {
  context?: {
    respond?: (params: { text: string, response_type?: 'ephemeral', replace_original?: boolean }) => Promise<unknown>
    client?: { chat: { postEphemeral: (params: { channel: string, user: string, text: string }) => Promise<unknown> } }
    channelId?: string
    userId?: string
    actorUserId?: string
  }
}

/**
 * Tells the person who triggered a failed handler that something went wrong: through the request's `response_url`
 * when there is one, else as an ephemeral message in the channel. Never throws.
 */
export async function reportSlackError(request: unknown, text: string): Promise<void> {
  const context = (request as ReportableRequest | null)?.context
  if (!context || !text) return
  try {
    if (typeof context.respond === 'function') {
      await context.respond({ text, response_type: 'ephemeral', replace_original: false })
      return
    }
    const user = context.actorUserId ?? context.userId
    if (context.client && context.channelId && user) {
      await context.client.chat.postEphemeral({ channel: context.channelId, user, text })
    }
  }
  catch (error) {
    console.error('[@frigear-nu/slack] Could not tell the user about an error:', error)
  }
}

export type SlackInstallOptions = {
  text: Required<SlackDefaultTexts>
  /** The generated `help` subcommand. Defaults to on. */
  help?: boolean
}

function handlerName(handler: SlackHandler): string {
  switch (handler.kind) {
    case 'command': return handler.command
    case 'event': return handler.event
    case 'action':
    case 'options': return String(handler.actionId)
    case 'message': return String(handler.pattern ?? '*')
    case 'middleware': return handler.stage ?? 'afterAuthorize'
    case 'assistant': return 'threads'
    default: return String(handler.callbackId)
  }
}

const label = (handler: SlackHandler, source?: string) => `${handler.kind} ${handlerName(handler)}${source ? ` (${source})` : ''}`

/** A lazy handler that logs a failure and tells the user, instead of failing silently. */
function guarded<R>(handler: SlackHandler, source: string | undefined, text: string, run: (request: R) => unknown): (request: R) => Promise<void> {
  return async (request) => {
    try {
      await run(request)
    }
    catch (error) {
      console.error(`[@frigear-nu/slack] The ${label(handler, source)} handler failed:`, error)
      await reportSlackError(request, text)
    }
  }
}

/** An ack that logs a failure and rethrows it (Slack then shows its own error), or a command's ephemeral error. */
function guardedAck<R, A>(handler: SlackHandler, source: string | undefined, ack: ((request: R) => A | Promise<A>) | undefined, fallback: (error: unknown) => A): (request: R) => Promise<A | ''> {
  if (!ack) return async () => ''
  return async (request) => {
    try {
      return await ack(request)
    }
    catch (error) {
      console.error(`[@frigear-nu/slack] The ${label(handler, source)} ack failed:`, error)
      return fallback(error)
    }
  }
}

const rethrow = (error: unknown): never => {
  throw error
}

/** Routes a command to its subcommand, the generated help, or its own handler. */
function commandRunner(handler: SlackCommandHandler, options: SlackInstallOptions) {
  const subcommands = handler.subcommands ?? {}
  const routed = Object.keys(subcommands).length > 0
  const help = options.help !== false
  return async (request: SlackCommandRequest) => {
    const parsed = slackArgs(request.payload.text)
    if (!routed) {
      await handler.handler?.({ ...request, args: parsed })
      return
    }
    const match = matchSlackSubcommand(subcommands, parsed)
    if (match) {
      await match.subcommand.handler({ ...request, args: match.args })
      return
    }
    const first = parsed.args[0]?.toLowerCase()
    if (!first && handler.handler) {
      await handler.handler({ ...request, args: parsed })
      return
    }
    const usage = slackCommandHelp(handler, options.text.helpTitle)
    if (!first || (help && first === 'help')) {
      await request.context.respond({ response_type: 'ephemeral', text: usage })
      return
    }
    const unknown = slackTemplate(options.text.unknownSubcommand, { subcommand: slackText.escape(parsed.args[0]!) })
    await request.context.respond({ response_type: 'ephemeral', text: `${unknown}\n${usage}` })
  }
}

/** A middleware that logs a failure and rethrows it: the request fails rather than skipping a check. */
function guardedMiddleware<R>(handler: SlackHandler, source: string | undefined, run: (request: R) => unknown): (request: R) => Promise<unknown> {
  return async (request) => {
    try {
      return (await run(request)) ?? undefined
    }
    catch (error) {
      console.error(`[@frigear-nu/slack] The ${label(handler, source)} failed:`, error)
      throw error
    }
  }
}

/** slack-edge's `Assistant` for a `defineSlackAssistant`, each part guarded. A missing `threadStarted` does nothing. */
function assistantFor(handler: SlackAssistantHandler, source: string | undefined, errorText: string): Assistant<SlackAppEnv> {
  const part = <R>(run: ((request: R) => unknown) | undefined) => run ? guarded(handler, source, errorText, run) : undefined
  return new Assistant<SlackAppEnv>({
    threadStarted: part(handler.threadStarted) ?? (async () => undefined),
    threadContextChanged: part(handler.threadContextChanged),
    userMessage: part(handler.userMessage),
  })
}

/** Registers one handler on the app. */
function install(app: SlackAppRegistrar, handler: SlackHandler, source: string | undefined, options: SlackInstallOptions): void {
  const errorText = options.text.error
  switch (handler.kind) {
    case 'command': {
      const ack = guardedAck(handler, source, handler.ack, () => ({ response_type: 'ephemeral' as const, text: errorText }))
      app.command(handler.command, ack, guarded(handler, source, errorText, commandRunner(handler, options)))
      break
    }
    case 'event':
      app.event(handler.event, guarded(handler, source, errorText, handler.handler))
      break
    case 'action':
      app.action(handler.actionId, guardedAck(handler, source, handler.ack, rethrow), guarded(handler, source, errorText, request => handler.handler?.(request as never)))
      break
    case 'view':
      app.view(handler.callbackId, guardedAck(handler, source, handler.ack, rethrow), guarded(handler, source, errorText, request => handler.handler?.(request as never)))
      break
    case 'shortcut':
      app.shortcut(handler.callbackId, guardedAck(handler, source, handler.ack, rethrow), guarded(handler, source, errorText, request => handler.handler?.(request as never)))
      break
    case 'message':
      app.message(handler.pattern, guarded(handler, source, errorText, handler.handler))
      break
    case 'options':
      // Slack shows "no results" for an empty list; a failed ack would show an error in the select.
      app.options(handler.actionId, guardedAck(handler, source, handler.ack, () => ({ options: [] })))
      break
    case 'middleware':
      if (handler.stage === 'beforeAuthorize') app.beforeAuthorize(guardedMiddleware(handler, source, handler.handler))
      else app.afterAuthorize(guardedMiddleware(handler, source, handler.handler))
      break
    case 'assistant':
      app.assistant(assistantFor(handler, source, errorText))
      break
  }
}

/** The valid handlers of the registry, with a warning for each file that exports none or the wrong kind. */
export function resolveSlackRegistry(entries: readonly SlackRegistryEntry[]): Array<{ handler: SlackHandler, source: string }> {
  const resolved: Array<{ handler: SlackHandler, source: string }> = []
  for (const entry of entries) {
    if (!isSlackHandler(entry.handler)) {
      console.warn(`[@frigear-nu/slack] ${entry.source} has no defineSlack*() default export: skipped. Prefix helper files with "_".`)
      continue
    }
    if (entry.kind && entry.handler.kind !== entry.kind) {
      console.warn(`[@frigear-nu/slack] ${entry.source} exports a ${entry.handler.kind} handler where a ${entry.kind} was expected.`)
    }
    resolved.push({ handler: entry.handler, source: entry.source })
  }
  return resolved
}

/**
 * Registers the app's handlers, then the built-in ones whose key (command, event, action id) no app handler claims.
 * Returns the handlers that were installed, in order. Two app handlers with one key: both are registered, and Slack's
 * first match wins for commands, actions and options (a warning says so); events run every handler; only the first
 * assistant is installed. Middleware runs in order, after slack-edge's own.
 */
export function installSlackHandlers(
  app: SlackAppRegistrar,
  handlers: ReadonlyArray<{ handler: SlackHandler, source?: string }>,
  defaults: readonly SlackHandler[],
  options: SlackInstallOptions,
): SlackHandler[] {
  const claimed = new Map<string, string>()
  const installed: SlackHandler[] = []
  for (const { handler, source } of handlers) {
    const key = slackHandlerKey(handler)
    if (key && claimed.has(key) && handler.kind !== 'event') {
      console.warn(`[@frigear-nu/slack] ${label(handler, source)} is also defined in ${claimed.get(key)}: the first one answers.`)
      // Every registered assistant would answer each thread, so only the first one is installed.
      if (handler.kind === 'assistant') continue
    }
    if (key && !claimed.has(key)) claimed.set(key, source ?? 'a module')
    install(app, handler, source, options)
    installed.push(handler)
  }
  for (const handler of defaults) {
    const key = slackHandlerKey(handler)
    if (key && claimed.has(key)) continue
    install(app, handler, 'built-in', options)
    installed.push(handler)
  }
  return installed
}
