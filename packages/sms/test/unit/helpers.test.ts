import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { buildSmsRegistry } from '../../src/runtime/utils/registry'
import { maskSmsNumber, normalizeSmsNumber, normalizeSmsSender } from '../../src/runtime/utils/phone'
import { parseTwilioForm, twilioSignature, twilioStatus, verifyTwilioSignature } from '../../src/runtime/utils/twilio'
import { resolveSmsDatabase } from '../../src/build'
import { smsApi } from '../../src/runtime/utils/api'

describe('normalizeSmsNumber', () => {
  it('reads E.164 with spaces, dashes and a 00 prefix', () => {
    expect(normalizeSmsNumber('+45 20 00 00 01')).toBe('+4520000001')
    expect(normalizeSmsNumber('0045-2000-0001')).toBe('+4520000001')
    expect(normalizeSmsNumber('(+1) 415.555.0100')).toBe('+14155550100')
  })

  it('refuses a number without a country code and anything else', () => {
    expect(normalizeSmsNumber('20000001')).toBeNull()
    expect(normalizeSmsNumber('+0123456789')).toBeNull()
    expect(normalizeSmsNumber('hello')).toBeNull()
    expect(normalizeSmsNumber(42)).toBeNull()
  })

  it('accepts sender names only for outbound sender selection', () => {
    expect(normalizeSmsSender(' Help Desk 2 ')).toBe('Help Desk 2')
    expect(normalizeSmsSender('0123456789A')).toBe('0123456789A')
    expect(normalizeSmsSender('0123456789AB')).toBeNull()
    expect(normalizeSmsSender('1234567')).toBeNull()
    expect(normalizeSmsSender('Info!')).toBeNull()
    expect(normalizeSmsNumber('Help Desk 2')).toBeNull()
  })

  it('masks a number for logs', () => {
    expect(maskSmsNumber('+4520000001')).toBe('+45••••0001')
  })
})

describe('buildSmsRegistry', () => {
  it('merges in order, a later type replacing an earlier one, and lists invalid ones', () => {
    const { registry, issues } = buildSmsRegistry([
      { providers: [{ type: 'twilio', label: 'Twilio', adapter: '/a/twilio' }, { type: 'device', label: 'Phones', adapter: '/a/device' }] },
      { providers: [{ type: 'twilio', label: 'Own Twilio', adapter: '/b/twilio', configSchema: [{ key: 'apiKey', label: 'API key', secret: true }] }] },
      { providers: [{ type: 'Bad Type', label: 'x', adapter: '/x' }, { type: 'nolabel', label: '', adapter: '/x' }, { type: 'nopath', label: 'x', adapter: '' }, { type: 'badkey', label: 'x', adapter: '/x', configSchema: [{ key: 'API-KEY', label: 'x' }] }] },
    ])
    expect(registry.adapters).toEqual({ twilio: '/b/twilio', device: '/a/device' })
    expect(registry.types.twilio).toMatchObject({ label: 'Own Twilio', creatable: true, configSchema: [{ key: 'apiKey', secret: true }] })
    expect(registry.types.device!.creatable).toBe(false)
    expect(issues).toHaveLength(4)
  })
})

describe('twilio signature', () => {
  const url = 'https://example.test/api/sms/webhooks/twilio/inbound'
  const params = { To: '+4520000001', From: '+4512345678', Body: 'Hej', MessageSid: 'SM1' }

  it('matches Twilio\'s algorithm (HMAC-SHA1 over the URL and the sorted parameters)', async () => {
    const data = url + Object.keys(params).sort().map(key => key + params[key as keyof typeof params]).join('')
    const expected = createHmac('sha1', 'token').update(data).digest('base64')
    expect(await twilioSignature('token', url, params)).toBe(expected)
    expect(await verifyTwilioSignature('token', url, params, expected)).toBe(true)
    expect(await verifyTwilioSignature('other', url, params, expected)).toBe(false)
    expect(await verifyTwilioSignature('token', `${url}?x=1`, params, expected)).toBe(false)
    expect(await verifyTwilioSignature('token', url, params, null)).toBe(false)
  })

  it('parses the form and maps statuses', () => {
    expect(parseTwilioForm('To=%2B4520000001&Body=a+b')).toEqual({ To: '+4520000001', Body: 'a b' })
    expect([twilioStatus('delivered'), twilioStatus('undelivered'), twilioStatus('sent'), twilioStatus('queued')]).toEqual(['delivered', 'failed', 'sent', undefined])
  })
})

describe('resolveSmsDatabase', () => {
  it('follows hub.db on auto, and requires it on true', () => {
    expect(resolveSmsDatabase(undefined, true)).toBe(true)
    expect(resolveSmsDatabase('auto', false)).toBe(false)
    expect(resolveSmsDatabase(false, true)).toBe(false)
    expect(resolveSmsDatabase(true, true)).toBe(true)
    expect(() => resolveSmsDatabase(true, false)).toThrow(/hub\.db/)
  })
})

describe('smsApi', () => {
  it('encodes ids', () => {
    expect(smsApi.admin.provider('a/b')).toBe('/api/admin/sms/providers/a%2Fb')
    expect(smsApi.device.result('smo_1')).toBe('/api/sms/device/outbox/smo_1/result')
    expect(smsApi.webhooks.inbound('twilio')).toBe('/api/sms/webhooks/twilio/inbound')
  })
})
