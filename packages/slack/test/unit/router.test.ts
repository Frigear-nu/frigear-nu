import { describe, expect, it } from 'vitest'
import { slackArgs } from '../../src/runtime/utils/args'
import { matchSlackSubcommand, slackCommandHelp, slackUsageHint } from '../../src/runtime/utils/router'
import type { SlackCommandDefinition } from '../../src/types'

const noop = () => undefined
const definition: SlackCommandDefinition = {
  command: '/ops',
  description: 'Operations',
  subcommands: {
    'ping': { description: 'Check the bot', handler: noop },
    'shift': { handler: noop },
    'shift list': { description: 'List shifts', usage: '[--all]', handler: noop },
  },
}

describe('subcommand router', () => {
  it('matches the longest subcommand, case-insensitively, and passes the rest', () => {
    const match = matchSlackSubcommand(definition.subcommands!, slackArgs('Shift LIST today --all'))
    expect(match?.name).toBe('shift list')
    expect(match?.args.args).toEqual(['today'])
    expect(match?.args.flags).toEqual({ all: true })
  })

  it('falls back to a shorter subcommand', () => {
    expect(matchSlackSubcommand(definition.subcommands!, slackArgs('shift swap 4'))?.name).toBe('shift')
  })

  it('returns null for unknown or missing subcommands', () => {
    expect(matchSlackSubcommand(definition.subcommands!, slackArgs('dance'))).toBeNull()
    expect(matchSlackSubcommand(definition.subcommands!, slackArgs(''))).toBeNull()
  })

  it('generates the usage hint with help, unless given', () => {
    expect(slackUsageHint(definition)).toBe('[ping|shift|shift list|help]')
    expect(slackUsageHint(definition, false)).toBe('[ping|shift|shift list]')
    expect(slackUsageHint({ ...definition, usageHint: '<what>' })).toBe('<what>')
    expect(slackUsageHint({ command: '/x' })).toBeUndefined()
  })

  it('generates the help text', () => {
    expect(slackCommandHelp(definition)).toBe([
      '*Usage: /ops*',
      'Operations',
      '• `/ops ping` – Check the bot',
      '• `/ops shift`',
      '• `/ops shift list [--all]` – List shifts',
    ].join('\n'))
  })
})
