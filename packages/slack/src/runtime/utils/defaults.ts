import type { AnyHomeTabBlock } from 'slack-edge'
import type { SlackCommandDefinition, SlackDefaultTexts } from '../../types'
import { slackBlocks } from './blocks'
import { slackUsageHint } from './router'
import { slackText } from './text'

/** The `action_id`s of the built-in account link buttons. */
export const SLACK_LINK_CONNECT_ACTION = 'slack_link_connect'
export const SLACK_LINK_DISCONNECT_ACTION = 'slack_link_disconnect'

/** The English fallbacks of the built-in handlers' texts. `{name}` is the app's name, `{user}` a mention. */
export const SLACK_DEFAULT_TEXTS: Required<SlackDefaultTexts> = {
  homeGreeting: 'Hi {user}, welcome to {name}.',
  homeLinked: 'Your Slack account is connected to your {name} account.',
  homeNotLinked: 'Connect your Slack account to your {name} account to use everything here.',
  homeLinkingOff: '',
  connect: 'Connect account',
  disconnect: 'Disconnect',
  commandsTitle: 'Commands',
  noCommands: 'This app has no slash commands yet.',
  helpTitle: 'Usage',
  unknownSubcommand: 'Unknown subcommand "{subcommand}".',
  linkedMessage: 'Your Slack account is now connected to your {name} account.',
  unlinkedMessage: 'Your Slack account is no longer connected to your {name} account.',
  linkConfirmPage: 'Connect the Slack account {slackUser} ({team}) to your {name} account? Only continue if this is your own Slack account.',
  linkConfirmButton: 'Connect',
  linkDonePage: 'Your Slack account is connected. You can go back to Slack.',
  linkExpiredPage: 'This link has expired or was already used. Open the app in Slack and try again.',
  error: 'Something went wrong. Please try again.',
}

/** A text with its `{placeholders}` filled in. Values are inserted as given: escape user input first. */
export function slackTemplate(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => key in values ? values[key]! : match)
}

export type SlackLinkBlocksInput = {
  userId: string
  appName: string
  text: Required<SlackDefaultTexts>
  /** Account linking: `null` when it is off. */
  link: { linked: boolean, connectUrl: string | null } | null
}

/** The account link section of the built-in App Home: the status with a Connect or Disconnect button. */
export function buildSlackLinkBlocks(input: SlackLinkBlocksInput): AnyHomeTabBlock[] {
  const values = { name: slackText.escape(input.appName), user: slackText.mention(input.userId) }
  if (!input.link) return input.text.homeLinkingOff ? [slackBlocks.section(slackTemplate(input.text.homeLinkingOff, values))] : []
  if (input.link.linked) {
    return [slackBlocks.section({
      text: slackTemplate(input.text.homeLinked, values),
      accessory: slackBlocks.button({ text: input.text.disconnect, actionId: SLACK_LINK_DISCONNECT_ACTION }),
    })]
  }
  if (!input.link.connectUrl) return []
  return [slackBlocks.section({
    text: slackTemplate(input.text.homeNotLinked, values),
    accessory: slackBlocks.button({ text: input.text.connect, actionId: SLACK_LINK_CONNECT_ACTION, url: input.link.connectUrl, style: 'primary' }),
  })]
}

export type SlackHomeInput = {
  userId: string
  appName: string
  text: Required<SlackDefaultTexts>
  commands: readonly SlackCommandDefinition[]
  /** The account link section (`buildSlackLinkBlocks`). */
  linkBlocks: readonly AnyHomeTabBlock[]
  help?: boolean
}

/** The blocks of the built-in App Home: a greeting, the account link section and the commands. */
export function buildSlackHomeBlocks(input: SlackHomeInput): AnyHomeTabBlock[] {
  const values = { name: slackText.escape(input.appName), user: slackText.mention(input.userId) }
  const blocks: AnyHomeTabBlock[] = [slackBlocks.section(slackTemplate(input.text.homeGreeting, values)), ...input.linkBlocks]

  blocks.push(slackBlocks.divider(), slackBlocks.header(input.text.commandsTitle))
  if (!input.commands.length) {
    blocks.push(slackBlocks.context(input.text.noCommands))
  }
  else {
    const lines = input.commands.map((command) => {
      const usage = slackUsageHint(command, input.help !== false)
      return `\`${command.command}${usage ? ` ${slackText.escape(usage)}` : ''}\`${command.description ? ` – ${slackText.escape(command.description)}` : ''}`
    })
    blocks.push(slackBlocks.section(lines.join('\n')))
  }
  return blocks
}
