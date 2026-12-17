import { describe, expect, it } from 'vitest'
import { slackArgs } from '../../src/runtime/utils/args'

describe('slackArgs', () => {
  it('splits words and flags', () => {
    expect(slackArgs('shift list "Main stage" --day=2 --all --no-past')).toEqual({
      args: ['shift', 'list', 'Main stage'],
      flags: { day: '2', all: true, past: false },
      raw: 'shift list "Main stage" --day=2 --all --no-past',
    })
  })

  it('handles empty, null and whitespace text', () => {
    expect(slackArgs(undefined)).toEqual({ args: [], flags: {}, raw: '' })
    expect(slackArgs('   ')).toEqual({ args: [], flags: {}, raw: '' })
  })

  it('keeps smart and single quotes together and allows empty quoted args', () => {
    expect(slackArgs('say “hello there” \'and you\' ""').args).toEqual(['say', 'hello there', 'and you', ''])
  })

  it('does not take the next word as a flag value', () => {
    expect(slackArgs('--all ping')).toEqual({ args: ['ping'], flags: { all: true }, raw: '--all ping' })
  })

  it('treats everything after -- as positional', () => {
    expect(slackArgs('a -- --b c').args).toEqual(['a', '--b', 'c'])
  })

  it('ignores prototype keys and invalid flag names', () => {
    const parsed = slackArgs('--__proto__=x --constructor --9 --ok')
    expect(parsed.flags).toEqual({ ok: true })
    expect(parsed.args).toEqual(['--__proto__=x', '--constructor', '--9'])
    expect(Object.getPrototypeOf(parsed.flags)).toBe(Object.prototype)
  })

  it('caps very long text', () => {
    expect(slackArgs('a'.repeat(10_000)).raw).toHaveLength(4000)
  })
})
