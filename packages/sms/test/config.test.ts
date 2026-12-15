import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { $fetch, fetch, setup, url } from '@nuxt/test-utils/e2e'
import { apiClient, expectApiError } from '@frigear-nu/module-kit/testing'
import { smsApi } from '../src/runtime/utils/api'
import { twilioSignature } from '../src/runtime/utils/twilio'
import type { SendSmsResult, SmsProviderDto } from '../src/types'
import { createToken, hooks, registerUser, send, twilioCalls } from './helpers'

// SMS with `sms.database: false`: config providers only, nothing stored.
describe('sms without its database', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/config', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/config/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))
  await setup({ rootDir, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

  let admin: { cookie: string } | undefined
  const adminCookie = async () => (admin ??= await registerUser('Admin', 'admin@admin.test')).cookie

  beforeEach(async () => {
    await twilioCalls(true)
    await hooks(true)
  })

  it('sends through the config provider with Basic auth and fires sms:sent', async () => {
    const result = await send<SendSmsResult>({ to: '+45 12 34 56 78', body: 'Hello', source: 'shifts', ref: 'r1' })
    expect(result).toMatchObject({ status: 'sent', numberId: 'twilio:+4520000001', providerId: 'twilio', externalId: expect.stringMatching(/^SM/) })
    const [call] = await twilioCalls()
    expect(call).toMatchObject({ url: 'https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json', method: 'POST', account: 'ACtest', token: 'test-auth-token', form: { To: '+4512345678', From: '+4520000001', Body: 'Hello' } })
    expect((await hooks()).map(entry => entry.hook)).toEqual(['sms:sent'])
  })

  it('routes an explicit from, and fails over to the next provider on an error', async () => {
    expect(await send<SendSmsResult>({ to: '+4512345678', body: 'From backup', from: '+4520000002' })).toMatchObject({ status: 'sent', providerId: 'backup' })
    await twilioCalls(true)
    // The first number refuses +4599…: the backup provider takes it.
    const result = await send<SendSmsResult>({ to: '+4599000000', body: 'Failover' })
    expect(result).toMatchObject({ status: 'sent', providerId: 'backup' })
    expect((await twilioCalls()).map(call => call.form.From)).toEqual(['+4520000001', '+4520000002'])
    // Without failover the explicit number's error is the answer.
    expect(await send<SendSmsResult>({ to: '+4599000000', body: 'No failover', from: '+4520000001', failover: false })).toMatchObject({ status: 'failed' })
    expect((await hooks()).some(entry => entry.hook === 'sms:failed')).toBe(true)
  })

  it('routes a configured sender name without treating it as a phone number', async () => {
    expect(await send<SendSmsResult>({ to: '+4512345678', body: 'Hello', from: 'Info Desk', failover: false })).toMatchObject({ status: 'sent', providerId: 'backup' })
    expect((await twilioCalls())[0]?.form.From).toBe('Info Desk')
  })

  it('refuses a recipient without a country code', async () => {
    await expectApiError($fetch('/api/test/send', { method: 'POST', body: { to: '12345678', body: 'x' } }), 400, 'invalid_number')
  })

  it('is notify\'s SMS driver', async () => {
    await $fetch('/api/test/notify', { method: 'POST', body: { to: ['+4512345678', '+4587654321'], body: 'From notify', meta: { from: '+4520000002' } } })
    const calls = await twilioCalls()
    expect(calls.map(call => [call.form.To, call.form.From])).toEqual([['+4512345678', '+4520000002'], ['+4587654321', '+4520000002']])
  })

  it('takes inbound texts on a verified webhook, once per message id', async () => {
    const path = smsApi.webhooks.inbound('twilio')
    const params = { MessageSid: 'SMin1', From: '+4512345678', To: '+4520000001', Body: 'Hi there' }
    const signature = await twilioSignature('test-auth-token', url(path), params)
    const post = (sig: string) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': sig }, body: new URLSearchParams(params).toString() })

    expect((await post('bad-signature')).status).toBe(401)
    const first = await post(signature)
    expect(first.status).toBe(200)
    expect(first.headers.get('content-type')).toContain('xml')
    // A retry of the same message fires nothing.
    expect((await post(signature)).status).toBe(200)
    const received = (await hooks()).filter(entry => entry.hook === 'sms:received')
    expect(received).toHaveLength(1)
    expect(received[0]!.ctx).toMatchObject({ from: '+4512345678', to: '+4520000001', body: 'Hi there', providerId: 'twilio', numberId: 'twilio:+4520000001' })
  })

  it('applies verified delivery reports (nothing stored without the database)', async () => {
    const path = smsApi.webhooks.status('twilio')
    const params = { MessageSid: 'SM000001', MessageStatus: 'delivered' }
    const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': await twilioSignature('test-auth-token', url(path), params) }, body: new URLSearchParams(params).toString() })
    expect(await response.json()).toEqual({ applied: 0 })
  })

  it('shows config providers read-only, without secrets, to admins (system-admin:read)', async () => {
    const providers = await apiClient({ cookie: await adminCookie() }).json<SmsProviderDto[]>('GET', smsApi.admin.providers)
    expect(providers.map(provider => [provider.id, provider.source, provider.configured])).toEqual([['twilio', 'config', true], ['backup', 'config', true], ['incomplete', 'config', false]])
    expect(providers[0]).toMatchObject({ config: { accountSid: 'ACtest' }, secretsSet: ['authToken'] })
    expect(JSON.stringify(providers)).not.toContain('test-auth-token')
  })

  it('checks system-admin:* with a cookie, a token and session-only writes', async () => {
    const crew = await registerUser('Crew', 'crew@example.com')
    await expectApiError(apiClient().json('GET', smsApi.admin.providers), 401)
    await expectApiError(apiClient({ cookie: crew.cookie }).json('GET', smsApi.admin.providers), 403)
    const cookie = await adminCookie()
    const readToken = await createToken(cookie, ['system-admin:read'])
    expect(await apiClient({ bearer: readToken }).json<unknown[]>('GET', smsApi.admin.providers)).toHaveLength(3)
    // A token without the permission, and a token on the session-only write permission.
    const otherToken = await createToken(cookie, ['sms:broadcast'])
    await expectApiError(apiClient({ bearer: otherToken }).json('GET', smsApi.admin.providers), 403, 'insufficient_scope')
    await expectApiError(apiClient({ bearer: readToken }).json('POST', smsApi.admin.providerTest('twilio'), { to: '+4512345678' }), 403, 'session_required')
  })

  it('sends a test message through a provider after checking its settings', async () => {
    const api = apiClient({ cookie: await adminCookie() })
    expect(await api.json<SendSmsResult>('POST', smsApi.admin.providerTest('backup'), { to: '+4512345678', body: 'Test' })).toMatchObject({ status: 'sent', providerId: 'backup' })
    // The incomplete provider fails its check (no auth token): Twilio refuses the account.
    await expectApiError(api.json('POST', smsApi.admin.providerTest('incomplete'), { to: '+4512345678' }), 400, 'provider_check_failed')
  })
})
