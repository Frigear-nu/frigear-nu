import { describe, expect, it } from 'vitest'
import type { SmsRouteNumber } from '../../src/runtime/utils/routing'
import { smsRoute } from '../../src/runtime/utils/routing'

const api = (id: string, number: string, extra: Partial<SmsRouteNumber> = {}): SmsRouteNumber => ({
  id,
  providerId: 'twilio',
  deviceId: null,
  number,
  label: null,
  simSubscriptionId: null,
  canSend: true,
  canReceive: true,
  operationId: null,
  isDefault: false,
  priority: 100,
  enabled: true,
  rateLimit: null,
  source: 'db',
  providerReady: true,
  providerPriority: 100,
  device: null,
  recentBulk: 0,
  ...extra,
})

const line = (id: string, number: string, extra: Partial<SmsRouteNumber> = {}, device: Partial<NonNullable<SmsRouteNumber['device']>> = {}): SmsRouteNumber => api(id, number, {
  providerId: 'device',
  deviceId: `dev-${id}`,
  rateLimit: 30,
  device: { platform: 'android', online: true, active: true, notifySms: true, ...device },
  ...extra,
})

const ids = (numbers: SmsRouteNumber[]) => numbers.map(number => number.id)

describe('smsRoute', () => {
  it('puts an explicit from (id or number) first, then the rest unless failover is off', () => {
    const numbers = [api('a', '+4511111111'), api('b', '+4522222222'), api('c', '+4533333333', { priority: 1 })]
    expect(ids(smsRoute(numbers, { from: 'b' }).candidates)).toEqual(['b', 'c', 'a'])
    expect(ids(smsRoute(numbers, { from: '0045 22 22 22 22' }).candidates)).toEqual(['b', 'c', 'a'])
    expect(ids(smsRoute(numbers, { from: 'b', failover: false }).candidates)).toEqual(['b'])
  })

  it('says when from names no usable number', () => {
    const numbers = [api('a', '+4511111111'), api('b', '+4522222222', { enabled: false })]
    expect(smsRoute(numbers, { from: '+4599999999' }).unknownFrom).toBe(true)
    expect(smsRoute(numbers, { from: 'b', failover: false })).toMatchObject({ candidates: [], unknownFrom: true })
  })

  it('prefers the operation\'s default number, then numbers of no operation, then other operations', () => {
    const numbers = [
      api('global', '+4511111111', { priority: 1 }),
      api('op', '+4522222222', { operationId: 'op1' }),
      api('op-default', '+4533333333', { operationId: 'op1', isDefault: true, priority: 500 }),
      api('other', '+4544444444', { operationId: 'op2', priority: 0 }),
    ]
    expect(ids(smsRoute(numbers, { operationId: 'op1' }).candidates)).toEqual(['op-default', 'op', 'global', 'other'])
    // Without an operation, numbers of no operation go first; operations' numbers are the last resort.
    expect(ids(smsRoute(numbers, {}).candidates)).toEqual(['global', 'op-default', 'other', 'op'])
  })

  it('orders by default, priority and the provider\'s priority', () => {
    const numbers = [
      api('late', '+4511111111', { priority: 200 }),
      api('early', '+4522222222', { priority: 10 }),
      api('tie-slow-provider', '+4533333333', { priority: 10, providerPriority: 900 }),
      api('default', '+4544444444', { priority: 999, isDefault: true }),
    ]
    expect(ids(smsRoute(numbers, {}).candidates)).toEqual(['default', 'early', 'tie-slow-provider', 'late'])
  })

  it('leaves out disabled numbers, receive-only numbers, providers that are not ready and tried numbers', () => {
    const numbers = [
      api('off', '+4511111111', { enabled: false }),
      api('receive', '+4522222222', { canSend: false }),
      api('unready', '+4533333333', { providerReady: false }),
      api('tried', '+4544444444'),
      api('ok', '+4555555555'),
    ]
    expect(ids(smsRoute(numbers, { tried: ['tried'] }).candidates)).toEqual(['ok'])
  })

  it('uses a phone only when it is paired and offers notify SMS', () => {
    const numbers = [
      line('revoked', '+4511111111', {}, { active: false }),
      line('quiet', '+4522222222', {}, { notifySms: false }),
      line('ok', '+4533333333'),
    ]
    expect(ids(smsRoute(numbers, { source: 'inbox' }).candidates)).toEqual(['ok'])
    // An explicit from bypasses the channel switch, but never a revoked phone.
    expect(ids(smsRoute(numbers, { from: 'quiet', failover: false }).candidates)).toEqual(['quiet'])
    expect(smsRoute(numbers, { from: 'revoked', failover: false }).candidates).toEqual([])
  })

  it('skips offline Android phones for bulk sends, not for one-off messages', () => {
    const numbers = [line('offline', '+4522222222', {}, { online: false })]
    expect(ids(smsRoute(numbers, { source: 'shifts' }).candidates)).toEqual([])
    expect(ids(smsRoute(numbers, { source: 'inbox' }).candidates)).toEqual(['offline'])
  })

  it('uses iPhones last: after API numbers and Android phones, also when offline (they are woken by email)', () => {
    const ios = line('ios', '+4511111111', { isDefault: true, priority: 0, operationId: 'op1' }, { platform: 'ios', online: false })
    const android = line('android', '+4522222222', { priority: 500 })
    const twilio = api('twilio', '+4533333333', { priority: 900 })
    for (const source of ['shifts', 'inbox', 'sms-broadcast', 'campaigns']) {
      expect(ids(smsRoute([ios, android, twilio], { source, operationId: 'op1' }).candidates), source).toEqual(source === 'sms-broadcast' || source === 'campaigns' ? ['twilio', 'android', 'ios'] : ['android', 'twilio', 'ios'])
    }
    // Only an iPhone: it sends, bulk too.
    expect(ids(smsRoute([ios], { source: 'shifts' }).candidates)).toEqual(['ios'])
    // An explicit from may pick it first.
    expect(ids(smsRoute([ios, android, twilio], { from: 'ios' }).candidates)).toEqual(['ios', 'android', 'twilio'])
    // It still needs notify SMS on, and keeps its bulk limit.
    expect(ids(smsRoute([line('off', '+4544444444', {}, { platform: 'ios', notifySms: false })], {}).candidates)).toEqual([])
    expect(smsRoute([line('full', '+4555555555', { rateLimit: 1, recentBulk: 1 }, { platform: 'ios' })], { source: 'shifts' })).toMatchObject({ candidates: [], throttled: true })
  })

  it('puts API providers before phones for broadcasts and campaigns', () => {
    const numbers = [line('phone', '+4511111111', { isDefault: true, priority: 0 }), api('twilio', '+4522222222', { priority: 900 })]
    expect(ids(smsRoute(numbers, { source: 'sms-broadcast' }).candidates)).toEqual(['twilio', 'phone'])
    expect(ids(smsRoute(numbers, { source: 'campaigns' }).candidates)).toEqual(['twilio', 'phone'])
    expect(ids(smsRoute(numbers, { source: 'shifts' }).candidates)).toEqual(['phone', 'twilio'])
  })

  it('throttles phones at their bulk limit and says so when nothing else can send', () => {
    const busy = line('busy', '+4511111111', { recentBulk: 30 })
    expect(smsRoute([busy], { source: 'sms-broadcast' })).toMatchObject({ candidates: [], throttled: true })
    expect(smsRoute([busy, api('twilio', '+4522222222')], { source: 'sms-broadcast' })).toMatchObject({ throttled: false })
    expect(ids(smsRoute([busy], { source: 'inbox' }).candidates)).toEqual(['busy'])
  })
})
