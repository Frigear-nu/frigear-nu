import { describe, expect, it } from 'vitest'
import { slackViewErrors, slackViewMetadata, slackViewValues } from '../../src/runtime/utils/views'

describe('slackViewValues', () => {
  it('flattens state values by block, and by block.action for blocks with several elements', () => {
    const view = {
      state: {
        values: {
          name: { name: { type: 'plain_text_input' as const, value: 'Ada' } },
          day: { day: { type: 'static_select' as const, selected_option: { text: { type: 'plain_text' as const, text: 'Fri' }, value: 'fri' } } },
          people: { people: { type: 'multi_users_select' as const, selected_users: ['U1', 'U2'] } },
          date: { date: { type: 'datepicker' as const, selected_date: '2026-07-01' } },
          empty: { empty: { type: 'plain_text_input' as const } },
          pair: {
            a: { type: 'plain_text_input' as const, value: '1' },
            b: { type: 'users_select' as const, selected_user: 'U3' },
          },
        },
      },
    }
    expect(slackViewValues(view)).toEqual({
      'name': 'Ada',
      'day': 'fri',
      'people': ['U1', 'U2'],
      'date': '2026-07-01',
      'empty': null,
      'pair.a': '1',
      'pair.b': 'U3',
    })
  })

  it('returns an empty object without state', () => {
    expect(slackViewValues(undefined)).toEqual({})
    expect(slackViewValues({})).toEqual({})
  })
})

describe('slackViewErrors and slackViewMetadata', () => {
  it('builds the errors ack', () => {
    expect(slackViewErrors({ name: 'Required' })).toEqual({ response_action: 'errors', errors: { name: 'Required' } })
  })

  it('round-trips metadata and rejects oversized or broken values', () => {
    const text = slackViewMetadata.encode({ shiftId: 4, tags: ['a'] })
    expect(slackViewMetadata.decode<{ shiftId: number }>({ private_metadata: text })?.shiftId).toBe(4)
    expect(slackViewMetadata.decode(text)).toEqual({ shiftId: 4, tags: ['a'] })
    expect(slackViewMetadata.decode('not json')).toBeNull()
    expect(slackViewMetadata.decode({})).toBeNull()
    expect(() => slackViewMetadata.encode('x'.repeat(3100))).toThrow(/3000/)
  })
})
