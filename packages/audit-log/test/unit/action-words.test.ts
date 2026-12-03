import { describe, expect, it } from 'vitest'
import { auditActionWords } from '../../src/runtime/utils/kinds'

describe('auditActionWords', () => {
  it('drops the module and reads the rest as words', () => {
    expect(auditActionWords('teams.member.removed')).toBe('Member removed')
    expect(auditActionWords('forms.submissionsExported')).toBe('Submissions exported')
    expect(auditActionWords('users.role_changed')).toBe('Role changed')
  })

  it('keeps a single segment, and the raw action when there are no words', () => {
    expect(auditActionWords('login')).toBe('Login')
    expect(auditActionWords('...')).toBe('...')
  })
})
