import { describe, expect, it } from 'vitest'
import { activityScopeKey, groupActivity, parseActivityScopeKey } from '../../src/runtime/utils/feed'

const at = (minute: number) => new Date(Date.UTC(2026, 11, 3, 12, minute))
const row = (id: string, action: string, actorId: string | null, minute: number) => ({ id, action, actorId, createdAt: at(minute) })

describe('scope keys', () => {
  it('joins and splits `type:id`, ids with colons included', () => {
    expect(activityScopeKey('operation', 'op_1')).toBe('operation:op_1')
    expect(parseActivityScopeKey('team:42')).toEqual({ type: 'team', id: '42' })
    expect(parseActivityScopeKey('thing:a:b')).toEqual({ type: 'thing', id: 'a:b' })
    expect(parseActivityScopeKey(':1')).toBeNull()
    expect(parseActivityScopeKey('team:')).toBeNull()
    expect(parseActivityScopeKey('team')).toBeNull()
  })
})

describe('groupActivity', () => {
  it('folds a run of one action by one actor close together, and nothing else', () => {
    const rows = [
      row('e5', 'crew.member.approved', '1', 50),
      row('e4', 'crew.member.approved', '1', 40),
      row('e3', 'crew.member.approved', '1', 30),
      row('e2', 'crew.member.approved', '2', 29),
      row('e1', 'teams.member.added', '2', 28),
    ]
    const groups = groupActivity(rows, { limit: 10 })
    expect(groups.map(group => group.entries.map(entry => entry.id))).toEqual([['e5', 'e4', 'e3'], ['e2'], ['e1']])
  })

  it('breaks a run with a gap longer than the window', () => {
    const groups = groupActivity([row('b', 'a.b.c', '1', 59), row('a', 'a.b.c', '1', 0)], { limit: 10, minutes: 30 })
    expect(groups).toHaveLength(2)
  })

  it('stops at `limit` lines, finishing the last one', () => {
    const rows = [row('d', 'x.y.z', '1', 4), row('c', 'x.y.z', '1', 3), row('b', 'a.b.c', '1', 2), row('a', 'a.b.c', '2', 1)]
    const groups = groupActivity(rows, { limit: 2 })
    expect(groups.map(group => group.entries.length)).toEqual([2, 1])
  })
})
