import type { SlackArgs } from '../../types'

const MAX_TEXT = 4000
const FLAG_NAME = /^[a-z][\w-]*$/i

/** Splits text into words, keeping "double" or 'single' quoted parts (and Slack's “smart” quotes) together. */
function tokenize(text: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quote: string | null = null
  let quoted = false
  const closing: Record<string, string> = { '"': '"', '\'': '\'', '“': '”', '‘': '’' }
  for (const char of text) {
    if (quote) {
      if (char === closing[quote]) quote = null
      else current += char
      continue
    }
    if (char in closing) {
      quote = char
      quoted = true
      continue
    }
    if (/\s/.test(char)) {
      if (current || quoted) tokens.push(current)
      current = ''
      quoted = false
      continue
    }
    current += char
  }
  if (current || quoted) tokens.push(current)
  return tokens
}

/**
 * Parses the text of a slash command into positional words and flags:
 *
 * ```ts
 * slackArgs('shift list "Main stage" --day=2 --all --no-past')
 * // { args: ['shift', 'list', 'Main stage'], flags: { day: '2', all: true, past: false }, raw: '...' }
 * ```
 *
 * Quotes group words, `--` ends the flags (everything after is positional), and a flag followed by a word that is not
 * a flag takes it as its value only in the `--name=value` form, so `--all ping` keeps `ping` positional. Text over
 * 4000 characters is cut.
 */
export function slackArgs(text: string | null | undefined): SlackArgs {
  const raw = (text ?? '').slice(0, MAX_TEXT).trim()
  const args: string[] = []
  const flags: Record<string, string | boolean> = {}
  let flagsDone = false
  for (const token of tokenize(raw)) {
    if (flagsDone || !token.startsWith('--') || token.length === 2) {
      if (token === '--' && !flagsDone) {
        flagsDone = true
        continue
      }
      args.push(token)
      continue
    }
    const body = token.slice(2)
    const eq = body.indexOf('=')
    const name = eq === -1 ? body : body.slice(0, eq)
    if (!FLAG_NAME.test(name) || name === '__proto__' || name === 'constructor' || name === 'prototype') {
      args.push(token)
      continue
    }
    if (eq !== -1) flags[name] = body.slice(eq + 1)
    else if (name.startsWith('no-') && name.length > 3) flags[name.slice(3)] = false
    else flags[name] = true
  }
  return { args, flags, raw }
}
