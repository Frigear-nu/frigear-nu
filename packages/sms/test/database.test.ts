import { fileURLToPath } from 'node:url'
import { rm } from 'node:fs/promises'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { $fetch, fetch, setup, url } from '@nuxt/test-utils/e2e'
import { apiClient, expectApiError } from '@frigear-nu/module-kit/testing'
import { inboxApi } from '@frigear-nu/inbox/api'
import { twilioSignature } from '../src/runtime/utils/twilio'
import { smsApi } from '../src/runtime/utils/api'
import type {
  SendSmsResult,
  SmsBroadcastDto,
  SmsBroadcastPreviewDto,
  SmsDeviceDto,
  SmsDeviceOutboxItemDto,
  SmsDeviceStateDto,
  SmsMessageDto,
  SmsNumberDto,
  SmsPairingDto,
  SmsPairResultDto,
  SmsProviderDto,
  SmsSendNumberDto,
} from '../src/types'
import { createToken, hooks, registerUser, send, twilioCalls } from './helpers'

type Page<T> = { items: T[], total: number }
type OutboxRow = { id: string, status: string, numberId: string | null, fromNumber: string | null, providerId: string | null, triedNumberIds: string[], source: string | null, error: string | null }

const row = <T>(table: string, id: string) => $fetch<T>(`/api/test/row?table=${table}&id=${encodeURIComponent(id)}`)
const runTask = (name: string, payload: Record<string, unknown> = {}) => $fetch<{ result: Record<string, number> }>('/api/test/task', { method: 'POST', body: { name, payload } })
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()

describe('sms with its database', async () => {
  const rootDir = fileURLToPath(new URL('./fixtures/database', import.meta.url))
  const dataDir = fileURLToPath(new URL('./fixtures/database/.data', import.meta.url))
  await rm(dataDir, { recursive: true, force: true })
  afterAll(() => rm(dataDir, { recursive: true, force: true }))
  await setup({ rootDir, dev: true, serverStartTimeout: 180_000, setupTimeout: 240_000 })

  let adminCookie: string
  let admin: ReturnType<typeof apiClient>
  let dbProvider: SmsProviderDto
  let device: SmsDeviceDto
  let token: string
  let phone: ReturnType<typeof apiClient>
  let line: SmsNumberDto

  beforeEach(async () => {
    await twilioCalls(true)
    await hooks(true)
  })

  describe('providers and numbers', () => {
    it('lists config providers, the phones and database providers, sealing secrets at rest', async () => {
      adminCookie = (await registerUser('Admin', 'admin@admin.test')).cookie
      admin = apiClient({ cookie: adminCookie })
      dbProvider = await admin.json<SmsProviderDto>('POST', smsApi.admin.providers, { type: 'twilio', name: 'Twilio DB', config: { accountSid: 'ACbackup' }, secrets: { authToken: 'backup-auth-token' }, priority: 50 })
      expect(dbProvider).toMatchObject({ source: 'db', configured: true, secretsSet: ['authToken'], config: { accountSid: 'ACbackup' } })
      expect(JSON.stringify(dbProvider)).not.toContain('backup-auth-token')

      const stored = await row<{ secretsEnc: string, config: Record<string, string> }>('smsProviders', dbProvider.id)
      expect(stored.secretsEnc).toMatch(/^v1\./)
      expect(stored.secretsEnc).not.toContain('backup-auth-token')
      expect(stored.config).toEqual({ accountSid: 'ACbackup' })

      const providers = await admin.json<SmsProviderDto[]>('GET', smsApi.admin.providers)
      expect(providers.map(provider => [provider.id, provider.source])).toEqual([['twilio', 'config'], ['device', 'config'], [dbProvider.id, 'db']])

      // A change without secrets keeps the stored one.
      const renamed = await admin.json<SmsProviderDto>('PATCH', smsApi.admin.provider(dbProvider.id), { name: 'Twilio backup' })
      expect(renamed).toMatchObject({ name: 'Twilio backup', secretsSet: ['authToken'] })
      // Config providers are read-only.
      await expectApiError(admin.json('PATCH', smsApi.admin.provider('twilio'), { name: 'x' }), 404)
    })

    it('needs a session to change providers (system-admin:write), and refuses an unknown type', async () => {
      const writeToken = await createToken(adminCookie, ['system-admin:read'])
      await expectApiError(apiClient({ bearer: writeToken }).json('POST', smsApi.admin.providers, { type: 'twilio', name: 'x' }), 403, 'session_required')
      await expectApiError(admin.json('POST', smsApi.admin.providers, { type: 'device', name: 'x' }), 400)
    })

    it('adds numbers and sends with the decrypted secret, routing by from, operation and priority', async () => {
      const backup = await admin.json<SmsNumberDto>('POST', smsApi.admin.numbers, { providerId: dbProvider.id, number: '+4520000100', label: 'Backup' })
      const operation = await admin.json<SmsNumberDto>('POST', smsApi.admin.numbers, { providerId: dbProvider.id, number: '+4520000101', operationId: 'op1', isDefault: true })
      await expectApiError(admin.json('POST', smsApi.admin.numbers, { providerId: dbProvider.id, number: '+4520000100' }), 409)

      // Without an operation: numbers of no operation, by priority (the backup number, 100, before the config one).
      expect(await send<SendSmsResult>({ to: '+4512345678', body: 'Auto' })).toMatchObject({ status: 'sent', numberId: backup.id, providerId: dbProvider.id })
      expect((await twilioCalls())[0]).toMatchObject({ account: 'ACbackup', token: 'backup-auth-token', form: { From: '+4520000100' } })
      // The operation's default number.
      expect(await send<SendSmsResult>({ to: '+4512345678', body: 'Op', operationId: 'op1' })).toMatchObject({ numberId: operation.id })
      // An explicit from.
      expect(await send<SendSmsResult>({ to: '+4512345678', body: 'From', from: '+4520000001' })).toMatchObject({ numberId: 'twilio:+4520000001', providerId: 'twilio' })
    })

    it('fails over to the next number on a provider error, recording the tries', async () => {
      const result = await send<SendSmsResult>({ to: '+4599000000', body: 'Failover', from: '+4520000001' })
      expect(result.status).toBe('sent')
      const stored = await row<OutboxRow>('smsOutbox', result.id)
      expect(stored.triedNumberIds[0]).toBe('twilio:+4520000001')
      expect(stored.triedNumberIds.length).toBe(2)
    })
  })

  it('sends from an admin sender name and records the provider price on the message log', async () => {
    const sender = await admin.json<SmsNumberDto>('POST', smsApi.admin.numbers, { providerId: dbProvider.id, number: 'Crew 2026', canReceive: true, priority: 9999 })
    expect(sender.canReceive).toBe(false)
    const result = await send<SendSmsResult>({ to: '+4512345678', from: sender.number, body: 'Named sender test', failover: false })
    expect((await twilioCalls())[0]?.form.From).toBe('Crew 2026')
    const path = smsApi.webhooks.status(dbProvider.id)
    const report = async (extra: Record<string, string>) => {
      const fields = { MessageSid: result.externalId!, MessageStatus: 'delivered', ...extra }
      return fetch(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': await twilioSignature('backup-auth-token', url(path), fields) }, body: new URLSearchParams(fields).toString() })
    }
    expect(await (await report({})).json()).toEqual({ applied: 1 })
    expect(await row('smsOutbox', result.id)).toMatchObject({ price: '-0.00750', currency: 'USD', status: 'delivered' })
    expect(await (await report({ Price: '0.00000', PriceUnit: 'EUR' })).json()).toEqual({ applied: 1 })
    expect(await (await report({ Price: '0.00000', PriceUnit: 'EUR' })).json()).toEqual({ applied: 0 })
    const log = await admin.json<Page<SmsMessageDto>>('GET', smsApi.admin.messages)
    expect(log.items.find(item => item.id === result.id)).toMatchObject({ price: '0.00000', currency: 'EUR' })
    await admin.json('DELETE', smsApi.admin.number(sender.id))
  })

  describe('phones', () => {
    it('pairs a phone with a one-time code and refuses the code again', async () => {
      device = await admin.json<SmsDeviceDto>('POST', smsApi.admin.devices, { name: 'Info tent', operationId: 'op1' })
      expect(device).toMatchObject({ paired: false, online: false, channels: { notifySms: true, inboxSms: true, push: true } })
      const pairing = await admin.json<SmsPairingDto>('POST', smsApi.admin.devicePairing(device.id), { purpose: 'pair' })
      expect(JSON.parse(pairing.qr)).toMatchObject({ code: pairing.code, purpose: 'pair' })

      const paired = await apiClient().json<SmsPairResultDto>('POST', smsApi.pair, { code: pairing.code, platform: 'android', lines: [{ subscriptionId: 1, number: '+4520000200', carrier: 'Telia', slot: 0 }, { subscriptionId: 2, number: null, slot: 1 }] })
      expect(paired.token).toMatch(/^smd_[\w-]{43}$/)
      expect(paired.device).toMatchObject({ id: device.id, paired: true, online: true, platform: 'android' })
      // New lines start off, for an admin to check.
      expect(paired.numbers.map(number => [number.simSubscriptionId, number.number, number.enabled])).toEqual([[1, '+4520000200', false], [2, null, false]])
      token = paired.token
      phone = apiClient({ bearer: token })

      await expectApiError(apiClient().json('POST', smsApi.pair, { code: pairing.code, platform: 'android' }), 400, 'invalid_code')
      // Without a code the caller must be an admin (sms:pair).
      await expectApiError(apiClient().json('POST', smsApi.pair, { platform: 'android', name: 'x' }), 401)
    })

    it('limits a phone token to sms:device', async () => {
      const state = await phone.json<SmsDeviceStateDto>('POST', smsApi.device.heartbeat, {})
      expect(state).toMatchObject({ device: { id: device.id }, queued: 0 })
      await expectApiError(phone.json('GET', smsApi.admin.providers), 403)
      await expectApiError(phone.json('GET', smsApi.admin.messages), 403)
      // A user never holds the device permission.
      await expectApiError(admin.json('POST', smsApi.device.heartbeat, {}), 403)
      await expectApiError(apiClient({ bearer: 'smd_not-a-real-token-at-all-000000000000000000' }).json('POST', smsApi.device.heartbeat, {}), 401)
    })

    it('queues for an enabled line, lets the phone claim it and report it sent', async () => {
      const lines = await admin.json<SmsNumberDto[]>('GET', smsApi.admin.numbers)
      line = lines.find(number => number.number === '+4520000200')!
      line = await admin.json<SmsNumberDto>('PATCH', smsApi.admin.number(line.id), { enabled: true, label: 'Info tent', isDefault: true, operationId: 'op1', priority: 1 })

      const queued = await send<SendSmsResult>({ to: '+4512345678', body: 'Via the phone', from: line.id })
      expect(queued).toMatchObject({ status: 'queued', numberId: line.id, providerId: 'device' })
      const items = await phone.json<SmsDeviceOutboxItemDto[]>('POST', smsApi.device.claim, {})
      expect(items).toEqual([{ id: queued.id, to: '+4512345678', body: 'Via the phone', from: '+4520000200', numberId: line.id, simSubscriptionId: 1 }])
      // Claimed once: a second claim gets nothing.
      expect(await phone.json('POST', smsApi.device.claim, {})).toEqual([])
      await phone.json('POST', smsApi.device.result(queued.id), { status: 'sent' })
      await phone.json('POST', smsApi.device.result(queued.id), { status: 'delivered' })
      expect(await row<OutboxRow>('smsOutbox', queued.id)).toMatchObject({ status: 'delivered' })
      expect((await hooks()).map(entry => entry.hook)).toEqual(['sms:sent', 'sms:delivered'])
    })

    it('fails over when the phone reports a failure, and when it does not claim in time', async () => {
      const failed = await send<SendSmsResult>({ to: '+4512345678', body: 'Will fail', operationId: 'op1' })
      expect(failed).toMatchObject({ status: 'queued', numberId: line.id })
      await phone.json('POST', smsApi.device.claim, {})
      await phone.json('POST', smsApi.device.result(failed.id), { status: 'failed', error: 'radio off' })
      const afterFailure = await row<OutboxRow>('smsOutbox', failed.id)
      expect(afterFailure.status).toBe('sent')
      expect(afterFailure.triedNumberIds[0]).toBe(line.id)

      const unclaimed = await send<SendSmsResult>({ to: '+4512345678', body: 'Not claimed', operationId: 'op1' })
      expect(unclaimed.status).toBe('queued')
      expect((await runTask('sms:sweep', { now: inMinutes(2) })).result.timedOut).toBeGreaterThanOrEqual(1)
      expect(await row<OutboxRow>('smsOutbox', unclaimed.id)).toMatchObject({ status: 'sent', triedNumberIds: expect.arrayContaining([line.id]) })
    })

    it('stores a received text once and makes it an inbox thread; a reply leaves from the same number', async () => {
      await $fetch('/api/test/inbox-account', { method: 'POST', body: { address: '+4520000200' } })
      const text = { from: '+4512345678', subscriptionId: 1, body: 'Where is the info tent?', externalId: 'android-sms-1' }
      expect(await phone.json('POST', smsApi.device.inbound, text)).toMatchObject({ status: 'received' })
      expect(await phone.json('POST', smsApi.device.inbound, text)).toMatchObject({ status: 'duplicate' })
      const received = (await hooks()).filter(entry => entry.hook === 'sms:received')
      expect(received).toHaveLength(1)
      expect(received[0]!.ctx).toMatchObject({ to: '+4520000200', from: '+4512345678', numberId: line.id, deviceId: device.id, operationId: 'op1' })

      const threads = await $fetch<Array<{ id: string, messages: Array<{ body: string, direction: string }> }>>('/api/test/inbox')
      expect(threads).toHaveLength(1)
      expect(threads[0]!.messages.map(message => message.body)).toEqual(['Where is the info tent?'])

      // A second text from the same number to the same line joins the open thread; another sender gets their own.
      await phone.json('POST', smsApi.device.inbound, { ...text, body: 'Found it, thanks', externalId: 'android-sms-2' })
      await phone.json('POST', smsApi.device.inbound, { ...text, from: '+4587654321', body: 'Hello?', externalId: 'android-sms-3' })
      const after = await $fetch<Array<{ id: string, messages: Array<{ body: string }> }>>('/api/test/inbox')
      expect(after.map(thread => thread.messages.map(message => message.body))).toEqual([['Where is the info tent?', 'Found it, thanks'], ['Hello?']])

      const reply = await admin.json<{ message: { id: string } }>('POST', inboxApi.admin.messages(threads[0]!.id), { body: 'Next to the stage.' })
      expect(reply.message.id).toBeTruthy()
      const sent = await admin.json<Page<SmsMessageDto>>('GET', `${smsApi.admin.messages}?direction=out&q=stage`)
      expect(sent.items[0]).toMatchObject({ source: 'inbox', from: '+4520000200', numberId: line.id, to: '+4512345678', status: 'queued' })
    })

    it('changes the phone\'s channels only with an unlock code', async () => {
      await expectApiError(phone.json('PATCH', smsApi.device.channels, { channels: { push: false }, unlockCode: 'x'.repeat(32) }), 400, 'invalid_code')
      const unlock = await admin.json<SmsPairingDto>('POST', smsApi.admin.devicePairing(device.id), { purpose: 'unlock' })
      expect(await phone.json<SmsDeviceDto>('PATCH', smsApi.device.channels, { channels: { push: false }, unlockCode: unlock.code })).toMatchObject({ channels: { push: false, notifySms: true } })
      await expectApiError(phone.json('PATCH', smsApi.device.channels, { channels: { push: true }, unlockCode: unlock.code }), 400, 'invalid_code')
      // An admin signed in on the phone (sms:pair) makes one too.
      const fromApp = await admin.json<SmsPairingDto>('POST', smsApi.unlock, { deviceId: device.id })
      expect(fromApp.purpose).toBe('unlock')
    })

    it('registers the phone for push as an sms-device owner', async () => {
      const registered = await phone.json<{ id: string, userId: number | null, owner: { type: string, id: string } }>('POST', smsApi.device.push, { platform: 'android', token: 'fcm-phone-token', secret: 'installation-secret-0123456789' })
      expect(registered).toMatchObject({ userId: null, owner: { type: 'sms-device', id: device.id } })
      expect(await row<{ pushDeviceId: string }>('smsDevices', device.id)).toMatchObject({ pushDeviceId: registered.id })
    })

    it('marks a silent phone offline, and a revoked token stops working at once', async () => {
      expect((await runTask('sms:sweep', { now: inMinutes(10) })).result.offline).toBe(1)
      expect((await hooks()).some(entry => entry.hook === 'sms:device:status' && entry.ctx.status === 'offline')).toBe(true)
      await admin.json('POST', smsApi.admin.deviceRevoke(device.id))
      await expectApiError(phone.json('POST', smsApi.device.heartbeat, {}), 401)
    })
  })

  describe('iPhones (Shortcuts, woken by email)', () => {
    let iphone: SmsDeviceDto
    let iosPhone: ReturnType<typeof apiClient>
    let iosLine: SmsNumberDto
    const wakeEmails = async () => (await hooks()).filter(entry => entry.hook === 'notify:email')

    it('pairs an iPhone and gives it a wake-up email and its one line', async () => {
      iphone = await admin.json<SmsDeviceDto>('POST', smsApi.admin.devices, { name: 'BA iPhone' })
      const pairing = await admin.json<SmsPairingDto>('POST', smsApi.admin.devicePairing(iphone.id), { purpose: 'pair' })
      const paired = await apiClient().json<SmsPairResultDto>('POST', smsApi.pair, { code: pairing.code, platform: 'ios' })
      expect(paired.numbers).toEqual([])
      iosPhone = apiClient({ bearer: paired.token })

      await expectApiError(admin.json('PATCH', smsApi.admin.device(iphone.id), { wakeEmail: 'not an email' }), 400)
      iphone = await admin.json<SmsDeviceDto>('PATCH', smsApi.admin.device(iphone.id), { wakeEmail: 'BA-iPhone@Example.test', number: '+45 20 00 03 00' })
      expect(iphone).toMatchObject({ platform: 'ios', wakeEmail: 'ba-iphone@example.test' })
      const lines = (await admin.json<SmsNumberDto[]>('GET', smsApi.admin.numbers)).filter(number => number.deviceId === iphone.id)
      // The admin typing the number is the check: the line is on at once, and the phone sees it on its next heartbeat.
      expect(lines.map(number => [number.simSubscriptionId, number.number, number.enabled])).toEqual([[0, '+4520000300', true]])
      iosLine = lines[0]!
      const state = await iosPhone.json<SmsDeviceStateDto>('POST', smsApi.device.heartbeat, { platform: 'ios' })
      expect(state.numbers.map(number => [number.number, number.enabled, number.canSend])).toEqual([['+4520000300', true, true]])
      // A number another provider or phone has already is refused, not dropped.
      await expectApiError(admin.json('PATCH', smsApi.admin.device(iphone.id), { number: '+4520000100' }), 409)
    })

    it('emails the iPhone when a message waits for it, at most once a minute', async () => {
      const first = await send<SendSmsResult>({ to: '+4512345678', body: 'From the iPhone', from: iosLine.id })
      expect(first).toMatchObject({ status: 'queued', numberId: iosLine.id, providerId: 'device' })
      expect((await wakeEmails()).map(entry => entry.ctx)).toEqual([{ to: 'ba-iphone@example.test', subject: 'Sysgear: messages waiting' }])

      await send<SendSmsResult>({ to: '+4512345679', body: 'Another one', from: iosLine.id })
      expect(await wakeEmails()).toHaveLength(1)

      // Still waiting a few minutes later: within the iPhone's claim timeout, so no failover, and one more email.
      const sweep = await runTask('sms:sweep', { now: inMinutes(3) })
      expect(sweep.result).toMatchObject({ woken: 1 })
      expect(await wakeEmails()).toHaveLength(2)
      expect(await row<OutboxRow>('smsOutbox', first.id)).toMatchObject({ status: 'queued', numberId: iosLine.id })
    })

    it('lets the iPhone claim and report its messages; its results stop at sent', async () => {
      const items = await iosPhone.json<SmsDeviceOutboxItemDto[]>('POST', smsApi.device.claim, {})
      expect(items.map(item => [item.body, item.from, item.simSubscriptionId])).toEqual([['From the iPhone', '+4520000300', 0], ['Another one', '+4520000300', 0]])
      await iosPhone.json('POST', smsApi.device.result(items[0]!.id), { status: 'sent' })
      await iosPhone.json('POST', smsApi.device.result(items[0]!.id), { status: 'delivered' })
      expect(await row<OutboxRow>('smsOutbox', items[0]!.id)).toMatchObject({ status: 'sent' })
      await iosPhone.json('POST', smsApi.device.result(items[1]!.id), { status: 'failed', error: 'shortcut_failed' })
      expect(await row<OutboxRow>('smsOutbox', items[1]!.id)).toMatchObject({ status: 'sent', triedNumberIds: expect.arrayContaining([iosLine.id]) })
      expect((await hooks()).filter(entry => entry.hook === 'sms:delivered')).toEqual([])
    })

    it('fails over when the iPhone does not claim within its own timeout', async () => {
      const waiting = await send<SendSmsResult>({ to: '+4512345670', body: 'Too slow', from: iosLine.id })
      expect(waiting.status).toBe('queued')
      expect((await runTask('sms:sweep', { now: inMinutes(5) })).result.timedOut).toBe(0)
      expect((await runTask('sms:sweep', { now: inMinutes(11) })).result.timedOut).toBeGreaterThanOrEqual(1)
      expect(await row<OutboxRow>('smsOutbox', waiting.id)).toMatchObject({ status: 'sent', triedNumberIds: expect.arrayContaining([iosLine.id]) })
    })
  })

  describe('notify and broadcasts', () => {
    it('is notify\'s SMS driver: every message is an outbox row', async () => {
      await $fetch('/api/test/notify', { method: 'POST', body: { to: '+4587654321', body: 'Shift reminder' } })
      const page = await admin.json<Page<SmsMessageDto>>('GET', `${smsApi.admin.messages}?direction=out&q=Shift%20reminder`)
      expect(page.items[0]).toMatchObject({ source: 'notify', topic: null, to: '+4587654321', status: 'sent' })
    })

    it('stores the sending module and topic: from notifyUser, and from a direct dispatch\'s meta', async () => {
      const person = await registerUser('Volunteer', 'volunteer@example.com')
      await $fetch('/api/test/phone', { method: 'POST', body: { email: person.email, phone: '+4530000050' } })
      await $fetch('/api/test/notify-user', { method: 'POST', body: { email: person.email, topic: 'shifts.reminder', body: 'Your shift starts at 18' } })
      await $fetch('/api/test/notify', { method: 'POST', body: { to: '+4530000051', body: 'Status changed', meta: { source: 'crew', topic: 'crew.status' } } })

      const fromNotifyUser = await admin.json<{ items: SmsMessageDto[], sources: string[] }>('GET', `${smsApi.admin.messages}?direction=out&source=shifts`)
      expect(fromNotifyUser.items).toHaveLength(1)
      expect(fromNotifyUser.items[0]).toMatchObject({ source: 'shifts', topic: 'shifts.reminder', to: '+4530000050' })
      const fromDispatch = await admin.json<{ items: SmsMessageDto[], sources: string[] }>('GET', `${smsApi.admin.messages}?direction=out&source=crew`)
      expect(fromDispatch.items[0]).toMatchObject({ source: 'crew', topic: 'crew.status', to: '+4530000051' })
      expect(fromDispatch.sources).toEqual(expect.arrayContaining(['crew', 'inbox', 'notify', 'shifts']))
      // A caller's `sms.meta` wins over the defaults: a campaign sent to people names itself and its From number.
      await $fetch('/api/test/notify-user', { method: 'POST', body: { email: person.email, topic: 'shifts.reminder', body: 'From a campaign', meta: { source: 'campaigns', ref: 'cmp_1', from: '+4520000001' } } })
      const campaign = await admin.json<{ items: SmsMessageDto[] }>('GET', `${smsApi.admin.messages}?direction=out&source=campaigns`)
      expect(campaign.items[0]).toMatchObject({ source: 'campaigns', topic: 'shifts.reminder', ref: 'cmp_1', from: '+4520000001' })
      // The hooks carry them too.
      expect((await hooks()).filter(entry => entry.hook === 'sms:sent').map(entry => [entry.ctx.source, entry.ctx.topic])).toEqual([['shifts', 'shifts.reminder'], ['crew', 'crew.status'], ['campaigns', 'shifts.reminder']])
    })

    it('passes notify\'s meta on: from, source and ref (a campaign\'s SMS)', async () => {
      const meta = { from: 'twilio:+4520000001', source: 'campaigns', ref: 'cmd_test' }
      await $fetch('/api/test/notify', { method: 'POST', body: { to: '+4587654322', body: 'Campaign text', meta } })
      const page = await admin.json<Page<SmsMessageDto>>('GET', `${smsApi.admin.messages}?direction=out&q=Campaign%20text`)
      expect(page.items[0]).toMatchObject({ source: 'campaigns', ref: 'cmd_test', from: '+4520000001', numberId: 'twilio:+4520000001', status: 'sent' })
    })

    it('lists the send numbers for a From picker with sms:send-numbers only', async () => {
      const numbers = await admin.json<SmsSendNumberDto[]>('GET', smsApi.admin.sendNumbers)
      expect(numbers.map(number => number.id)).toContain('twilio:+4520000001')
      expect(numbers.every(number => number.number.startsWith('+'))).toBe(true)
      expect(await apiClient({ bearer: await createToken(adminCookie, ['sms:send-numbers']) }).json<SmsSendNumberDto[]>('GET', smsApi.admin.sendNumbers)).toEqual(numbers)
      await expectApiError(apiClient({ bearer: await createToken(adminCookie, ['system-admin:read']) }).json('GET', smsApi.admin.sendNumbers), 403, 'insufficient_scope')
      const guest = await registerUser('Guest', 'guest@guest.test')
      await expectApiError(apiClient({ cookie: guest.cookie }).json('GET', smsApi.admin.sendNumbers), 403)
    })

    it('previews and sends a broadcast to grant members with a phone, honouring their choice', async () => {
      const reaches = await registerUser('Crew 1', 'one@crew.test')
      const optedOut = await registerUser('Crew 2', 'two@crew.test')
      await registerUser('Crew 3', 'three@crew.test')
      const { id: reachesId } = await $fetch<{ id: number }>('/api/test/phone', { method: 'POST', body: { email: reaches.email, phone: '+4530000001' } })
      const { id: optedOutId } = await $fetch<{ id: number }>('/api/test/phone', { method: 'POST', body: { email: optedOut.email, phone: '+4530000002' } })
      await $fetch('/api/test/choices', { method: 'POST', body: { userId: optedOutId, choices: { 'sms.broadcast': { sms: false } } } })
      expect(reachesId).toBeGreaterThan(0)

      const audience = { grants: [{ kind: 'role', role: 'crew' }], numbers: ['+4530000009'] }
      expect(await admin.json<SmsBroadcastPreviewDto>('POST', smsApi.admin.broadcastPreview, { audience })).toEqual({ recipients: 2, noPhone: 1, optedOut: 1 })
      await expectApiError(admin.json('POST', smsApi.admin.broadcastPreview, { audience: { grants: [{ kind: 'public' }] } }), 400)

      const broadcast = await admin.json<SmsBroadcastDto>('POST', smsApi.admin.broadcasts, { audience, body: 'Doors open at 18' })
      expect(broadcast).toMatchObject({ total: 2, queued: 2, sent: 0 })
      // Sent right after the answer, without waiting for the `sms:deliver` cron (previews never run it).
      await expect.poll(async () => (await admin.json<SmsBroadcastDto[]>('GET', smsApi.admin.broadcasts))[0]?.sent).toBe(2)
      expect((await runTask('sms:deliver')).result).toMatchObject({ processed: 0 })
      expect((await admin.json<{ items: SmsMessageDto[] }>('GET', `${smsApi.admin.messages}?direction=out&source=sms-broadcast`)).items).toHaveLength(2)
      const [listed] = await admin.json<SmsBroadcastDto[]>('GET', smsApi.admin.broadcasts)
      expect(listed).toMatchObject({ id: broadcast.id, sent: 2, failed: 0, queued: 0 })
      // Automatic prefers API providers.
      expect((await twilioCalls()).map(call => call.form.To).sort()).toEqual(['+4530000001', '+4530000009'])
    })

    it('needs sms:broadcast', async () => {
      const crew = await registerUser('Crew 4', 'four@crew.test')
      await expectApiError(apiClient({ cookie: crew.cookie }).json('POST', smsApi.admin.broadcastPreview, { audience: { numbers: ['+4530000009'] } }), 403)
    })
  })
})
