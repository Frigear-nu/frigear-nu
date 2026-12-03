import { describe, expect, it } from 'vitest'
import { apiError } from '@frigear-nu/module-kit/server'
import { SeedRefusedError, SeedValidationError } from '@frigear-nu/module-kit/seed'
import { toAdminSeedError, withAdminSeedErrors } from '../../src/runtime/server/seed-errors'

type HttpError = { statusCode: number, statusMessage: string, data: { code: string, errors?: string[] } }

describe('demo data route errors', () => {
  it('answers a write refusal with 409 and the engine\'s code, without the log prefix', () => {
    const error = toAdminSeedError(new SeedRefusedError('seed_foreign_rows', '[@frigear-nu/module-kit] seed: users holds 3 seed row(s) this plan does not have (demo data from another seed number); remove it first.')) as HttpError
    expect(error).toMatchObject({ statusCode: 409, data: { code: 'seed_foreign_rows' } })
    expect(error.statusMessage).toMatch(/^users holds 3 seed row/)
    expect(toAdminSeedError(new SeedRefusedError('seed_id_range', 'near'))).toMatchObject({ statusCode: 409, data: { code: 'seed_id_range' } })
  })

  it('answers an invalid plan with 500 seed_invalid and every problem', () => {
    const error = toAdminSeedError(new SeedValidationError(['users.email: not reserved', 'teams.name: not null'])) as HttpError
    expect(error).toMatchObject({ statusCode: 500, data: { code: 'seed_invalid', errors: ['users.email: not reserved', 'teams.name: not null'] } })
  })

  it('passes API errors and anything else through', async () => {
    const refused = apiError(403, 'seed_refused', 'Seeding is not allowed here.')
    expect(toAdminSeedError(refused)).toBe(refused)
    const other = new Error('boom')
    expect(toAdminSeedError(other)).toBe(other)
    await expect(withAdminSeedErrors(() => Promise.reject(new SeedRefusedError('seed_id_range', 'near')))).rejects.toMatchObject({ statusCode: 409 })
    expect(await withAdminSeedErrors(async () => 42)).toBe(42)
  })
})
