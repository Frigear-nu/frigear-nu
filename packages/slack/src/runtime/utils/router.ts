import type { SlackArgs, SlackCommandDefinition, SlackSubcommand } from '../../types'

export type SlackSubcommandMatch = {
  /** The subcommand's key (`'shift list'`). */
  name: string
  subcommand: SlackSubcommand
  /** The arguments after the subcommand's words. */
  args: SlackArgs
}

const words = (name: string) => name.trim().split(/\s+/).filter(Boolean).map(word => word.toLowerCase())

/**
 * The subcommand the text names: the longest key whose words start the positional arguments (case-insensitive), so
 * `shift list` wins over `shift`. `null` when none matches.
 */
export function matchSlackSubcommand(subcommands: Record<string, SlackSubcommand>, parsed: SlackArgs): SlackSubcommandMatch | null {
  const given = parsed.args.map(arg => arg.toLowerCase())
  let best: SlackSubcommandMatch | null = null
  let bestLength = 0
  for (const [name, subcommand] of Object.entries(subcommands)) {
    const keyWords = words(name)
    if (!keyWords.length || keyWords.length <= bestLength || keyWords.length > given.length) continue
    if (keyWords.every((word, index) => given[index] === word)) {
      best = { name, subcommand, args: { ...parsed, args: parsed.args.slice(keyWords.length) } }
      bestLength = keyWords.length
    }
  }
  return best
}

/** The usage hint of a command with subcommands: `[ping|shift list|help]`. */
export function slackUsageHint(definition: SlackCommandDefinition, withHelp = true): string | undefined {
  if (definition.usageHint) return definition.usageHint
  const names = Object.keys(definition.subcommands ?? {})
  if (!names.length) return undefined
  if (withHelp && !names.some(name => name.trim().toLowerCase() === 'help')) names.push('help')
  return `[${names.join('|')}]`
}

/** The generated help of a command: one line per subcommand, in mrkdwn. */
export function slackCommandHelp(definition: SlackCommandDefinition, title = 'Usage'): string {
  const lines = [`*${title}: ${definition.command}*`]
  if (definition.description) lines.push(definition.description)
  for (const [name, subcommand] of Object.entries(definition.subcommands ?? {})) {
    const usage = subcommand.usage ? ` ${subcommand.usage}` : ''
    lines.push(`• \`${definition.command} ${name}${usage}\`${subcommand.description ? ` – ${subcommand.description}` : ''}`)
  }
  return lines.join('\n')
}
