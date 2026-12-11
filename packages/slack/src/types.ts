import type {
  AckResponse,
  AssistantThreadContextChangedEvent,
  AssistantThreadEventRequest,
  AssistantThreadStartedEvent,
  AssistantUserMessageEventRequest,
  BlockAction,
  BlockSuggestion,
  BlockElementAction,
  EventRequest,
  GlobalShortcut,
  Installation,
  MessageAckResponse,
  MessageEventRequest,
  MessageEventSubtypes,
  MessageShortcut,
  OptionsAckResponse,
  PreAuthorizeSlackMiddlewareRequest,
  SlackAppEnv,
  SlackMiddlewareRequest,
  SlackRequest,
  SlackResponse,
  SlackRequestWithOptionalRespond,
  SlackRequestWithRespond,
  SlashCommand,
  SupportedEventType,
  ViewAckResponse,
  ViewClosed,
  ViewSubmission,
} from 'slack-edge'

// ---------------------------------------------------------------------------------------------------------------------
// Module options
// ---------------------------------------------------------------------------------------------------------------------

/** The Slack app manifest settings that are not derived from the handlers. */
export type SlackManifestOptions = {
  /** The app's name in Slack. Defaults to `'App'`; set it in the host app. */
  name?: string
  /** The bot user's display name. Defaults to `name`. */
  displayName?: string
  /** A short description shown in Slack. */
  description?: string
  /** A hex background colour for the app's tile, e.g. `'#1d1c1d'`. */
  backgroundColor?: string
  /**
   * Bot scopes on top of the derived ones: `chat:write` and `im:write` always, `commands`, each handled event's scope,
   * and `users:read` with account linking or a user resolver.
   */
  scopes?: string[]
  /**
   * Ask for the profile email (`users:read` and `users:read.email`): `getSlackUser`, `findSlackUserByEmail` and the
   * `email` a user resolver gets. Turn it on for a resolver that matches by email. Defaults to off.
   */
  userEmails?: boolean
  /** User scopes, for apps that act as the user (OAuth mode only). */
  userScopes?: string[]
  /** The App Home tab. Defaults to on when an `app_home_opened` handler exists (the built-in one counts). */
  homeTab?: boolean
  /** The Messages tab of the App Home. Defaults to on. */
  messagesTab?: boolean
  /** Whether people can write to the bot in the Messages tab. Defaults to off (read only) unless a message handler exists. */
  messagesTabWritable?: boolean
}

/** Texts of the built-in handlers. Every key has an English fallback. `{name}` is the app's name. */
export type SlackDefaultTexts = {
  homeGreeting?: string
  homeLinked?: string
  homeNotLinked?: string
  homeLinkingOff?: string
  connect?: string
  disconnect?: string
  commandsTitle?: string
  noCommands?: string
  helpTitle?: string
  unknownSubcommand?: string
  linkedMessage?: string
  unlinkedMessage?: string
  linkConfirmPage?: string
  linkConfirmButton?: string
  linkDonePage?: string
  linkExpiredPage?: string
  error?: string
}

export type SlackDefaultsOptions = {
  /** The built-in App Home (greeting, account link status, commands). Replaced by any `app_home_opened` handler. */
  appHome?: boolean
  /** A `help` subcommand on every command with subcommands, listing them. A `help` subcommand you define wins. */
  help?: boolean
  /** Account linking: the connect and disconnect buttons and `GET <routeBase>/link`. Needs Auth and a database. */
  linking?: boolean
  /** Fires `slack:uninstalled` (and, in OAuth mode, deletes the installation) on `app_uninstalled`/`tokens_revoked`. */
  uninstall?: boolean
  /** Texts of the built-in handlers, with English fallbacks. */
  text?: SlackDefaultTexts
}

export type ModuleOptions = {
  /** Where the module's routes live. Defaults to `/api/slack`. */
  routeBase?: string
  /** The folder (relative to each layer's root) whose files are handlers. Defaults to `server/slack`. */
  handlersDir?: string
  /** Settings of the generated Slack app manifest. */
  manifest?: SlackManifestOptions
  /**
   * Serve the manifest at `GET <routeBase>/manifest`. Defaults to on in development only. It holds no secrets, only
   * the commands, events, scopes and URLs.
   */
  manifestRoute?: boolean
  /** The Nitro storage base for installations, OAuth state, retries and link nonces. Defaults to `slack`. */
  storage?: string
  /** The built-in handlers, each on by default. Your own handler for the same command, event or action replaces one. */
  defaults?: SlackDefaultsOptions
}

/** Private runtime config (`useRuntimeConfig().slack`), set through `NUXT_SLACK_*`. */
export type SlackRuntimeConfig = {
  /** `NUXT_SLACK_SIGNING_SECRET`. Without it every route answers 501. */
  signingSecret: string
  /** `NUXT_SLACK_BOT_TOKEN`: the bot token of one workspace (`xoxb-...`). Not used in OAuth mode. */
  botToken: string
  /** `NUXT_SLACK_CLIENT_ID` and `NUXT_SLACK_CLIENT_SECRET`: set both for OAuth mode (installs into many workspaces). */
  clientId: string
  clientSecret: string
  /** `NUXT_SLACK_STATE_SECRET`: signs account link tokens. Falls back to the signing secret. */
  stateSecret: string
  /** `NUXT_SLACK_APP_URL`: the public origin used in the manifest and link URLs. Defaults to the request's origin. */
  appUrl: string
  routeBase: string
  storage: string
  /** Whether account linking is on (Auth and a database are installed and `defaults.linking` is not off). */
  linking: boolean
  defaults: Required<Omit<SlackDefaultsOptions, 'text'>>
  text: Required<SlackDefaultTexts>
  manifest: SlackManifestOptions
}

// ---------------------------------------------------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------------------------------------------------

type MaybePromise<T> = T | Promise<T>

/** The parsed text of a slash command: positional words and `--flags`. */
export type SlackArgs = {
  /** Positional words, quotes removed (`"two words"` is one). */
  args: string[]
  /** `--name value`, `--name=value` and bare `--name` (`true`). `--no-name` is `false`. */
  flags: Record<string, string | boolean>
  /** The text as typed, trimmed. */
  raw: string
}

export type SlackCommandRequest = SlackRequestWithRespond<SlackAppEnv, SlashCommand>
export type SlackCommandHandlerRequest = SlackCommandRequest & { args: SlackArgs }

export type SlackSubcommand = {
  /** One line for the generated help. */
  description?: string
  /** What follows the subcommand, for the generated help: `'<name> [--all]'`. */
  usage?: string
  handler: (request: SlackCommandHandlerRequest) => MaybePromise<unknown>
}

export type SlackCommandDefinition = {
  /** The slash command, with its slash: `'/ping'`. */
  command: string
  /** Shown in Slack's command picker and in the generated help. */
  description?: string
  /** Shown after the command in Slack's picker: `'[ping|help]'`. Generated from the subcommands when missing. */
  usageHint?: string
  /** Slack escapes mentions and channels in the text. Defaults to `true`. */
  shouldEscape?: boolean
  /** Runs within Slack's 3 seconds. Defaults to an empty ack. */
  ack?: (request: SlackCommandRequest) => MaybePromise<MessageAckResponse>
  /** Runs after the ack. With `subcommands` it runs when no subcommand is given (default: the help). */
  handler?: (request: SlackCommandHandlerRequest) => MaybePromise<unknown>
  /** Subcommands, routed by the first words of the text: `{ ping: {...}, 'shift list': {...} }`. */
  subcommands?: Record<string, SlackSubcommand>
}

export type SlackEventDefinition<T extends SupportedEventType = SupportedEventType> = {
  event: T
  /** The bot scopes the event needs, for the manifest. Required for events the module has no scope for. */
  scopes?: string[]
  handler: (request: EventRequest<SlackAppEnv, T>) => MaybePromise<unknown>
}

export type SlackActionRequest = SlackRequestWithOptionalRespond<SlackAppEnv, BlockAction<BlockElementAction>>

export type SlackActionDefinition = {
  /** The `action_id` of the element, or a pattern. */
  actionId: string | RegExp
  ack?: (request: SlackActionRequest) => MaybePromise<AckResponse>
  handler?: (request: SlackActionRequest) => MaybePromise<unknown>
}

export type SlackViewRequest = SlackRequestWithOptionalRespond<SlackAppEnv, ViewSubmission> | SlackRequest<SlackAppEnv, ViewClosed>

export type SlackViewDefinition = {
  /** The `callback_id` of the modal, or a pattern. */
  callbackId: string | RegExp
  /** Runs within 3 seconds: return `slackViewErrors({...})` to keep the modal open with errors. */
  ack?: (request: SlackViewRequest) => MaybePromise<ViewAckResponse>
  handler?: (request: SlackViewRequest) => MaybePromise<unknown>
}

export type SlackShortcutRequest = SlackRequest<SlackAppEnv, GlobalShortcut> | SlackRequestWithRespond<SlackAppEnv, MessageShortcut>

export type SlackShortcutDefinition = {
  callbackId: string
  /** Shown in Slack's shortcut menu. */
  name: string
  description: string
  /** `global` (the shortcut menu) or `message` (a message's menu). Defaults to `global`. */
  type?: 'global' | 'message'
  ack?: (request: SlackShortcutRequest) => MaybePromise<AckResponse>
  handler?: (request: SlackShortcutRequest) => MaybePromise<unknown>
}

export type SlackMessageChannelType = 'channels' | 'groups' | 'im' | 'mpim'
export type SlackMessageRequest = MessageEventRequest<SlackAppEnv, MessageEventSubtypes>

export type SlackMessageDefinition = {
  /** Text the message must contain, or a pattern. Every message when missing. */
  pattern?: string | RegExp
  /** Where the bot listens, for the manifest's events and scopes. Defaults to `['channels', 'im']`. */
  in?: SlackMessageChannelType[]
  handler: (request: SlackMessageRequest) => MaybePromise<unknown>
}

export type SlackOptionsRequest = SlackRequest<SlackAppEnv, BlockSuggestion>

export type SlackOptionsDefinition = {
  /** The `action_id` of the external select (or multi-select), or a pattern. */
  actionId: string | RegExp
  /**
   * Answers within Slack's 3 seconds with the options to show: `{ options: [...] }` or `{ option_groups: [...] }`.
   * `payload.value` is what the user typed. There is no `handler`: the answer is the ack.
   */
  ack: (request: SlackOptionsRequest) => MaybePromise<OptionsAckResponse>
}

export type SlackBeforeAuthorizeRequest = PreAuthorizeSlackMiddlewareRequest<SlackAppEnv>
export type SlackAfterAuthorizeRequest = SlackMiddlewareRequest<SlackAppEnv>

/**
 * Middleware runs for every request, before the handler. Returning a response stops the request there and answers
 * Slack with it; returning nothing lets it go on.
 */
export type SlackMiddlewareDefinition
  = | {
    /** `beforeAuthorize`: before the workspace's token is looked up (`context` has no `client` yet). */
    stage: 'beforeAuthorize'
    handler: (request: SlackBeforeAuthorizeRequest) => MaybePromise<SlackResponse | undefined>
  }
  | {
    /** `afterAuthorize` (the default, slack-edge's `use`): with the signed-in `context.client`. */
    stage?: 'afterAuthorize'
    handler: (request: SlackAfterAuthorizeRequest) => MaybePromise<SlackResponse | undefined>
  }

export type SlackAssistantThreadStartedRequest = AssistantThreadEventRequest<SlackAppEnv, AssistantThreadStartedEvent>
export type SlackAssistantThreadContextChangedRequest = AssistantThreadEventRequest<SlackAppEnv, AssistantThreadContextChangedEvent>
export type SlackAssistantUserMessageRequest = AssistantUserMessageEventRequest<SlackAppEnv>

export type SlackAssistantDefinition = {
  /** Shown in the assistant's panel in Slack, for the manifest (`assistant_view`). Defaults to the manifest's `description`. */
  description?: string
  /** Prompts the panel suggests in every new thread, for the manifest. Set them per thread with `context.setSuggestedPrompts`. */
  suggestedPrompts?: Array<{ title: string, message: string }>
  /** A user opened a new assistant thread: greet them, `context.setSuggestedPrompts`. */
  threadStarted?: (request: SlackAssistantThreadStartedRequest) => MaybePromise<unknown>
  /** The user moved to another channel with the panel open. Default: the new context is saved for `context.threadContext`. */
  threadContextChanged?: (request: SlackAssistantThreadContextChangedRequest) => MaybePromise<unknown>
  /** The user wrote in an assistant thread: `context.setStatus`, then `context.say`. */
  userMessage?: (request: SlackAssistantUserMessageRequest) => MaybePromise<unknown>
}

export type SlackCommandHandler = SlackCommandDefinition & { kind: 'command' }
export type SlackEventHandler = SlackEventDefinition & { kind: 'event' }
export type SlackActionHandler = SlackActionDefinition & { kind: 'action' }
export type SlackViewHandler = SlackViewDefinition & { kind: 'view' }
export type SlackShortcutHandler = SlackShortcutDefinition & { kind: 'shortcut' }
export type SlackMessageHandler = SlackMessageDefinition & { kind: 'message' }
export type SlackOptionsHandler = SlackOptionsDefinition & { kind: 'options' }
export type SlackMiddlewareHandler = SlackMiddlewareDefinition & { kind: 'middleware' }
export type SlackAssistantHandler = SlackAssistantDefinition & { kind: 'assistant' }

/** What every `defineSlack*` returns: a definition tagged with its kind. */
export type SlackHandler
  = | SlackCommandHandler
    | SlackEventHandler
    | SlackActionHandler
    | SlackViewHandler
    | SlackShortcutHandler
    | SlackMessageHandler
    | SlackOptionsHandler
    | SlackMiddlewareHandler
    | SlackAssistantHandler

export type SlackHandlerKind = SlackHandler['kind']

/** A handler file registered at build time (`registerSlackHandler`, or found in `handlersDir`). */
export type RegisteredSlackHandler = {
  /** Absolute path to a file whose default export is a `defineSlack*(...)` result. */
  file: string
  /** The kind the file should export. Checked at runtime when given. */
  kind?: SlackHandlerKind
}

/** A registry entry at runtime: the file's default export, and where it came from. */
export type SlackRegistryEntry = {
  source: string
  kind?: SlackHandlerKind
  handler: unknown
}

// ---------------------------------------------------------------------------------------------------------------------
// Workspaces, users and linking
// ---------------------------------------------------------------------------------------------------------------------

/** Which workspace a helper acts in. Optional with a bot token; `teamId` (or `enterpriseId`) is needed in OAuth mode. */
export type SlackTeamRef = {
  teamId?: string
  enterpriseId?: string
}

export type SlackUserProfile = {
  id: string
  teamId: string | null
  name: string | null
  realName: string | null
  displayName: string | null
  /** The profile email (needs the `users:read.email` scope). `null` when unknown or not confirmed. */
  email: string | null
  isBot: boolean
  isAdmin: boolean
  deleted: boolean
  tz: string | null
  image: string | null
}

/** What a user resolver gets. */
export type SlackUserResolverInput = SlackTeamRef & {
  slackUserId: string
  /** The Slack profile, or `null` when it could not be loaded. */
  profile: SlackUserProfile | null
  /** The profile's confirmed email, or `null`. */
  email: string | null
}

/** Maps a Slack user to an app user id. Return `null` when there is none. */
export type SlackUserResolver = (input: SlackUserResolverInput) => MaybePromise<number | string | null | undefined>

/** `resolveSlackActor`: who in the app a Slack user is. */
export type SlackActor = {
  slackUserId: string
  teamId: string | null
  enterpriseId: string | null
  email: string | null
  profile: SlackUserProfile | null
  /** The app user id: the stored link first, then the resolver. `null` when unknown. */
  userId: number | string | null
  /** Where `userId` came from. */
  via: 'link' | 'resolver' | null
}

/** A stored link between a Slack user and an app user. */
export type SlackUserLink = {
  enterpriseId: string | null
  teamId: string
  slackUserId: string
  userId: number
  /** How the link was made: `link` (the connect flow) or `oidc` (Sign in with Slack). */
  source: 'link' | 'oidc'
  createdAt: Date
}

/** The account link store. Present when linking is on. */
export type SlackLinkStore = {
  find: (teamId: string, slackUserId: string) => Promise<SlackUserLink | null>
  findByUser: (userId: number) => Promise<SlackUserLink[]>
  save: (link: Omit<SlackUserLink, 'createdAt'>) => Promise<void>
  remove: (teamId: string, slackUserId: string) => Promise<boolean>
}

/** What the link route needs from `@frigear-nu/auth`. Internal. */
export type SlackAuthBridge = {
  getAuth: (event: import('h3').H3Event) => Promise<{ kind: string, user: { id: string | number } } | null>
  getLoginPath: (event?: import('h3').H3Event) => string
}

// ---------------------------------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------------------------------

export type SlackInstalledContext = SlackTeamRef & {
  installation: Installation
}

export type SlackUninstalledContext = SlackTeamRef & {
  reason: 'app_uninstalled' | 'tokens_revoked'
}

export type SlackLinkedContext = SlackTeamRef & {
  teamId: string
  slackUserId: string
  userId: number
}

export type { Installation }

// ---------------------------------------------------------------------------------------------------------------------
// slack-edge's types, so an app can type its own helpers without depending on slack-edge
// ---------------------------------------------------------------------------------------------------------------------

export type {
  // Payloads
  BlockAction,
  MessageBlockAction,
  ViewBlockAction,
  BlockElementAction,
  BlockElementActions,
  ButtonAction,
  StaticSelectAction,
  MultiStaticSelectAction,
  ExternalSelectAction,
  MultiExternalSelectAction,
  UsersSelectAction,
  MultiUsersSelectAction,
  ConversationsSelectAction,
  MultiConversationsSelectAction,
  ChannelsSelectAction,
  MultiChannelsSelectAction,
  OverflowAction,
  DatepickerAction,
  RadioButtonsAction,
  CheckboxesAction,
  PlainTextInputAction,
  SlashCommand,
  ViewSubmission,
  ViewClosed,
  GlobalShortcut,
  MessageShortcut,
  DataSubmissionView,
  ViewStateValue,
  SlackEvent,
  SupportedEventType,
  EventRequest,
  MessageEventRequest,
  BlockSuggestion,
  AssistantThreadStartedEvent,
  AssistantThreadContextChangedEvent,
  // Acks
  AckResponse,
  OptionsAckResponse,
  SlackResponse,
  MessageAckResponse,
  ViewAckResponse,
  // Blocks and views
  AnyMessageBlock,
  AnyHomeTabBlock,
  AnyModalBlock,
  AnyOption,
  PlainTextField,
  ModalView,
  HomeTabView,
  // The Web API client and the app's env
  SlackAPIClient,
  SlackAppEnv,
} from 'slack-edge'
