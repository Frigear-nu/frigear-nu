import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'
import type { PlanGrant } from '../../src/types'
import { planGrantPlans, planGrantSchema, unknownGrantPlans } from '../../src/runtime/utils/grants'

const hasActiveSubscription = vi.fn(async (_userId: number, _options: { plans?: string[] }) => true)
const listSubscribedUserIds = vi.fn(async (_plans?: string[]) => [3, 7])
vi.mock('../../src/runtime/server/utils/subscriptions', () => ({ hasActiveSubscription, listSubscribedUserIds }))
// `validate` reads the configured plans from the (Nitro auto-imported) runtime config.
vi.stubGlobal('useRuntimeConfig', () => ({ subscriptions: { plans: { member: { rank: 1 }, patron: { rank: 2 } } } }))
afterAll(() => vi.unstubAllGlobals())

const { default: planKind } = await import('../../src/runtime/server/grants/plan')

const event = {} as H3Event
const grant = (plans: PlanGrant['plans']): PlanGrant => ({ kind: 'plan', plans })

describe('the plan grant schema', () => {
  it('accepts any plan and a list of plan keys', () => {
    expect(planGrantSchema.safeParse(grant('*')).success).toBe(true)
    expect(planGrantSchema.safeParse(grant(['member', 'patron'])).success).toBe(true)
  })

  it('rejects an empty list, empty keys, other wildcards and extra keys', () => {
    for (const value of [
      { kind: 'plan', plans: [] },
      { kind: 'plan', plans: [''] },
      { kind: 'plan', plans: 'member' },
      { kind: 'plan', plans: '**' },
      { kind: 'plan' },
      { kind: 'plan', plans: '*', extra: 1 },
      { kind: 'role', plans: '*' },
    ]) {
      expect(planGrantSchema.safeParse(value).success, JSON.stringify(value)).toBe(false)
    }
  })

  it('reads the plans a grant names', () => {
    expect(planGrantPlans(grant('*'))).toBeUndefined()
    expect(planGrantPlans(grant(['member', 'member', 'patron']))).toEqual(['member', 'patron'])
    expect(unknownGrantPlans(grant(['member', 'gold']), ['member'])).toEqual(['gold'])
    expect(unknownGrantPlans(grant('*'), [])).toEqual([])
  })
})

describe('the plan grant kind', () => {
  beforeEach(() => {
    hasActiveSubscription.mockClear()
    hasActiveSubscription.mockResolvedValue(true)
    listSubscribedUserIds.mockClear()
  })

  it('admits nobody anonymous, and no user id that is not a number, without looking anything up', async () => {
    expect(await planKind.matches({ event, user: null, grant: grant('*') })).toBe(false)
    expect(await planKind.matches({ event, user: { id: 'abc' }, grant: grant('*') })).toBe(false)
    expect(hasActiveSubscription).not.toHaveBeenCalled()
  })

  it('asks for an entitled subscription on the named plans, any plan for `*`', async () => {
    expect(await planKind.matches({ event, user: { id: 7 }, grant: grant('*') })).toBe(true)
    expect(hasActiveSubscription).toHaveBeenLastCalledWith(7, { plans: undefined })
    expect(await planKind.matches({ event, user: { id: '7' }, grant: grant(['member']) })).toBe(true)
    expect(hasActiveSubscription).toHaveBeenLastCalledWith(7, { plans: ['member'] })
    hasActiveSubscription.mockResolvedValue(false)
    expect(await planKind.matches({ event, user: { id: 7 }, grant: grant(['patron']) })).toBe(false)
  })

  it('lists the subscribers of every plan the grants name, in one call', async () => {
    expect([...await planKind.members({ event, grants: [grant(['member']), grant(['patron', 'member'])] })]).toEqual([3, 7])
    expect(listSubscribedUserIds).toHaveBeenCalledTimes(1)
    expect(listSubscribedUserIds).toHaveBeenLastCalledWith(['member', 'patron'])
  })

  it('lists every subscriber when one grant is `*`', async () => {
    await planKind.members({ event, grants: [grant(['member']), grant('*')] })
    expect(listSubscribedUserIds).toHaveBeenLastCalledWith()
  })

  it('refuses plans the app has not configured', async () => {
    expect(await planKind.validate!({ event, grant: grant('*') })).toBeUndefined()
    expect(await planKind.validate!({ event, grant: grant(['member', 'patron']) })).toBeUndefined()
    expect(await planKind.validate!({ event, grant: grant(['gold']) })).toBe('"gold" is not a plan.')
    expect(await planKind.validate!({ event, grant: grant(['gold', 'member', 'silver']) })).toBe('"gold", "silver" are not plans.')
  })
})
