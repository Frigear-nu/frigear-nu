import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccessDto } from '@frigear-nu/auth/policies'
import { useAuthorization } from '../../src/runtime/app/composables/useAuthorization'

const fetchAccess = vi.fn<() => Promise<AccessDto>>()
const states = new Map<string, { value: unknown }>()
let app: object

vi.mock('#auth/shared-policies', () => ({ policies: [] }))
vi.mock('#imports', () => ({
  computed: (get: () => unknown) => ({ get value() { return get() } }),
  createError: (error: unknown) => error,
  useNuxtApp: () => app,
  useRequestFetch: () => fetchAccess,
  useRuntimeConfig: () => ({ public: {} }),
  useState: (key: string, initial: () => unknown) => {
    if (!states.has(key)) states.set(key, { value: initial() })
    return states.get(key)
  },
  useUserSession: () => ({ user: { value: { id: 1 } } }),
}))

const admin: AccessDto = { kind: 'session', scopes: [], permissions: ['admin:access'] }

describe('authorization access loading', () => {
  beforeEach(() => {
    app = {}
    states.clear()
    fetchAccess.mockReset()
  })

  it('retries a failed lookup on the next navigation', async () => {
    fetchAccess.mockRejectedValueOnce({ statusCode: 500 }).mockResolvedValueOnce(admin)
    const authorization = useAuthorization()
    await expect(authorization.ensure()).rejects.toMatchObject({ statusCode: 500 })
    expect(authorization.can('admin:access')).toBe(false)
    await expect(authorization.ensure()).resolves.toEqual(admin)
    expect(authorization.can('admin:access')).toBe(true)
    await expect(authorization.ensure()).resolves.toEqual(admin)
    expect(fetchAccess).toHaveBeenCalledTimes(2)
  })

  it('caches a 401 as a confirmed signed-out session', async () => {
    fetchAccess.mockRejectedValueOnce({ statusCode: 401 })
    const authorization = useAuthorization()
    await expect(authorization.ensure()).resolves.toBeNull()
    await expect(authorization.ensure()).resolves.toBeNull()
    expect(fetchAccess).toHaveBeenCalledTimes(1)
  })

  it('uses the newer lookup when an older lookup finishes after a session change', async () => {
    const previous = Promise.withResolvers<AccessDto>()
    fetchAccess.mockReturnValueOnce(previous.promise).mockRejectedValueOnce({ statusCode: 401 })
    const authorization = useAuthorization()
    const first = authorization.ensure()
    await expect(authorization.refresh()).resolves.toBeNull()
    previous.resolve(admin)
    await expect(first).resolves.toBeNull()
    expect(authorization.can('admin:access')).toBe(false)
  })
})
