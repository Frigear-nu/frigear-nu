import type { SlackAssistantHandler, SlackHandler, SlackManifestOptions, SlackMessageChannelType } from '../../types'
import { slackUsageHint } from './router'

/**
 * The bot scope each event needs. Events not listed need `scopes` on their `defineSlackEvent`; `[]` means none.
 * https://api.slack.com/events
 */
export const SLACK_EVENT_SCOPES: Record<string, string[]> = {
  'app_home_opened': [],
  'app_mention': ['app_mentions:read'],
  'app_uninstalled': [],
  'tokens_revoked': [],
  'app_rate_limited': [],
  'assistant_thread_started': ['assistant:write'],
  'assistant_thread_context_changed': ['assistant:write'],
  'channel_archive': ['channels:read'],
  'channel_created': ['channels:read'],
  'channel_deleted': ['channels:read'],
  'channel_left': ['channels:read'],
  'channel_rename': ['channels:read'],
  'channel_unarchive': ['channels:read'],
  'member_joined_channel': ['channels:read'],
  'member_left_channel': ['channels:read'],
  'group_archive': ['groups:read'],
  'group_left': ['groups:read'],
  'group_rename': ['groups:read'],
  'emoji_changed': ['emoji:read'],
  'file_shared': ['files:read'],
  'file_created': ['files:read'],
  'file_deleted': ['files:read'],
  'link_shared': ['links:read'],
  'pin_added': ['pins:read'],
  'pin_removed': ['pins:read'],
  'reaction_added': ['reactions:read'],
  'reaction_removed': ['reactions:read'],
  'star_added': ['stars:read'],
  'star_removed': ['stars:read'],
  'subteam_created': ['usergroups:read'],
  'subteam_members_changed': ['usergroups:read'],
  'subteam_updated': ['usergroups:read'],
  'team_join': ['users:read'],
  'team_rename': ['team:read'],
  'team_domain_change': ['team:read'],
  'user_change': ['users:read'],
  'user_status_changed': ['users:read'],
  'dnd_updated_user': ['dnd:read'],
  'im_created': ['im:read'],
  'message.channels': ['channels:history'],
  'message.groups': ['groups:history'],
  'message.im': ['im:history'],
  'message.mpim': ['mpim:history'],
}

/** Events every app subscribes to, so uninstalls and revoked tokens are cleaned up. */
const ALWAYS_EVENTS = ['app_uninstalled', 'tokens_revoked']
const DEFAULT_MESSAGE_CHANNELS: SlackMessageChannelType[] = ['channels', 'im']

export type SlackManifestInput = {
  handlers: readonly SlackHandler[]
  options?: SlackManifestOptions
  /** The public origin, e.g. `https://example.com`. */
  appUrl: string
  /** Where the routes live. Defaults to `/api/slack`. */
  routeBase?: string
  /** Adds the OAuth redirect URL (multi-workspace install). */
  oauth?: boolean
  /** The `help` subcommand is added to commands with subcommands (for the usage hints). */
  help?: boolean
  /** Account linking is on: `resolveSlackActor` loads profiles (`users:read`). */
  linking?: boolean
  /** A user resolver is set (`defineSlackUserResolver`): it gets the Slack profile (`users:read`). */
  userResolver?: boolean
}

export type SlackManifest = {
  display_information: { name: string, description?: string, background_color?: string }
  features: {
    app_home: { home_tab_enabled: boolean, messages_tab_enabled: boolean, messages_tab_read_only_enabled: boolean }
    bot_user: { display_name: string, always_online: boolean }
    slash_commands?: Array<{ command: string, url: string, description: string, usage_hint?: string, should_escape: boolean }>
    shortcuts?: Array<{ name: string, type: 'global' | 'message', callback_id: string, description: string }>
    assistant_view?: { assistant_description: string, suggested_prompts?: Array<{ title: string, message: string }> }
  }
  oauth_config: { redirect_urls?: string[], scopes: { bot: string[], user?: string[] } }
  settings: {
    event_subscriptions: { request_url: string, bot_events: string[] }
    interactivity: { is_enabled: boolean, request_url?: string, message_menu_options_url?: string }
    org_deploy_enabled: boolean
    socket_mode_enabled: boolean
    token_rotation_enabled: boolean
  }
}

export class SlackManifestError extends Error {
  constructor(public readonly problems: string[]) {
    super(`[@frigear-nu/slack] The Slack manifest cannot be built:\n- ${problems.join('\n- ')}`)
    this.name = 'SlackManifestError'
  }
}

const unique = (values: string[]) => [...new Set(values)].sort()

/**
 * The Slack app manifest for the registered handlers: slash commands, bot events, shortcuts, interactivity (on when an
 * action, view, shortcut or options handler exists, with the options load URL for the last), the assistant view and
 * its events, the scopes they need and every URL pointing at `<appUrl><routeBase>/events`. The
 * scopes are `chat:write` and `im:write` always, `users:read` with account linking or a user resolver, and
 * `users:read.email` with `options.userEmails`, on top of each handler's. Throws
 * `SlackManifestError` for an event with no known scope and no `scopes`, or a command registered twice.
 */
export function buildSlackManifest(input: SlackManifestInput): SlackManifest {
  const options = input.options ?? {}
  const base = `${input.appUrl.replace(/\/+$/, '')}${input.routeBase ?? '/api/slack'}`
  const eventsUrl = `${base}/events`
  const problems: string[] = []
  // `im:write` always: the DM helpers (`sendSlackMessage({ user })`, `sendSlackToUser`, the "connected" DM of account
  // linking) open the DM with `conversations.open`, which needs it even for a bot that only answers commands.
  const scopes = ['chat:write', 'im:write', ...(options.scopes ?? [])]
  if (input.linking || input.userResolver || options.userEmails) scopes.push('users:read')
  if (options.userEmails) scopes.push('users:read.email')
  const events = new Set<string>(ALWAYS_EVENTS)
  const commands = new Map<string, NonNullable<SlackManifest['features']['slash_commands']>[number]>()
  const shortcuts: NonNullable<SlackManifest['features']['shortcuts']> = []
  let interactive = false
  let hasOptions = false
  let hasMessages = false
  let assistant: SlackAssistantHandler | undefined

  for (const handler of input.handlers) {
    switch (handler.kind) {
      case 'command': {
        if (commands.has(handler.command)) {
          problems.push(`The command ${handler.command} is defined twice.`)
          break
        }
        const usage = slackUsageHint(handler, input.help !== false)
        commands.set(handler.command, {
          command: handler.command,
          url: eventsUrl,
          description: handler.description || handler.command,
          ...(usage ? { usage_hint: usage } : {}),
          should_escape: handler.shouldEscape ?? true,
        })
        scopes.push('commands')
        break
      }
      case 'event': {
        const known = handler.scopes ?? SLACK_EVENT_SCOPES[handler.event]
        if (!known) {
          problems.push(`The event "${handler.event}" needs \`scopes\` on its defineSlackEvent (the module does not know its scope; use [] for none).`)
          break
        }
        events.add(handler.event)
        scopes.push(...known)
        break
      }
      case 'message': {
        hasMessages = true
        for (const where of handler.in?.length ? handler.in : DEFAULT_MESSAGE_CHANNELS) {
          events.add(`message.${where}`)
          scopes.push(...SLACK_EVENT_SCOPES[`message.${where}`]!)
        }
        break
      }
      case 'shortcut':
        interactive = true
        scopes.push('commands')
        shortcuts.push({ name: handler.name, type: handler.type ?? 'global', callback_id: handler.callbackId, description: handler.description })
        break
      case 'action':
      case 'view':
        interactive = true
        break
      case 'options':
        interactive = true
        hasOptions = true
        break
      case 'assistant':
        // The assistant's threads live in the bot's DMs: its user messages are `message.im` events.
        assistant ??= handler
        hasMessages = true
        for (const event of ['assistant_thread_started', 'assistant_thread_context_changed', 'message.im']) events.add(event)
        scopes.push('assistant:write', 'im:history')
        break
      case 'middleware':
        break
    }
  }
  if (problems.length) throw new SlackManifestError(problems)

  const name = options.name || 'App'
  const homeTab = options.homeTab ?? events.has('app_home_opened')
  return {
    display_information: {
      name,
      ...(options.description ? { description: options.description } : {}),
      ...(options.backgroundColor ? { background_color: options.backgroundColor } : {}),
    },
    features: {
      app_home: {
        home_tab_enabled: homeTab,
        messages_tab_enabled: options.messagesTab ?? true,
        messages_tab_read_only_enabled: !(options.messagesTabWritable ?? hasMessages),
      },
      bot_user: { display_name: options.displayName || name, always_online: true },
      ...(commands.size ? { slash_commands: [...commands.values()] } : {}),
      ...(shortcuts.length ? { shortcuts } : {}),
      ...(assistant
        ? {
            assistant_view: {
              assistant_description: assistant.description || options.description || name,
              ...(assistant.suggestedPrompts?.length ? { suggested_prompts: assistant.suggestedPrompts } : {}),
            },
          }
        : {}),
    },
    oauth_config: {
      ...(input.oauth ? { redirect_urls: [`${base}/oauth_redirect`] } : {}),
      scopes: {
        bot: unique(scopes),
        ...(options.userScopes?.length ? { user: unique(options.userScopes) } : {}),
      },
    },
    settings: {
      event_subscriptions: { request_url: eventsUrl, bot_events: unique([...events]) },
      interactivity: interactive
        ? { is_enabled: true, request_url: eventsUrl, ...(hasOptions ? { message_menu_options_url: eventsUrl } : {}) }
        : { is_enabled: false },
      org_deploy_enabled: false,
      socket_mode_enabled: false,
      token_rotation_enabled: false,
    },
  }
}

const YAML_PLAIN = /^[\w./:@#-][\w ./:@#-]*$/
const YAML_RESERVED = /^(?:true|false|yes|no|on|off|null|~|-?\d[\d.e+-]*)$/i

function yamlScalar(value: unknown): string {
  if (typeof value === 'string') return YAML_PLAIN.test(value) && !YAML_RESERVED.test(value) && !value.includes(': ') && !value.endsWith(':') ? value : JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return 'null'
}

function toYaml(value: unknown, indent: string): string {
  if (Array.isArray(value)) {
    if (!value.length) return ' []'
    return value.map((item) => {
      if (item && typeof item === 'object') {
        const body = toYaml(item, `${indent}  `).replace(/^\n\s*/, '')
        return `\n${indent}- ${body}`
      }
      return `\n${indent}- ${yamlScalar(item)}`
    }).join('')
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined)
    if (!entries.length) return ' {}'
    return entries.map(([key, item]) => {
      const rendered = item && typeof item === 'object' ? toYaml(item, `${indent}  `) : ` ${yamlScalar(item)}`
      return `\n${indent}${yamlScalar(key)}:${rendered}`
    }).join('')
  }
  return ` ${yamlScalar(value)}`
}

/** The manifest as YAML, for Slack's "Create an app from a manifest" dialog (it accepts JSON too). */
export function toSlackManifestYaml(manifest: SlackManifest): string {
  return `${toYaml(manifest, '').replace(/^\n/, '')}\n`
}
