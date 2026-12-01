import type { SendSmsResult, SmsDeviceChannels, SmsDeviceDto, SmsDeviceLine, SmsDeviceOutboxItemDto, SmsDeviceStateDto, SmsNumberDto, SmsPairResultDto } from '@frigear-nu/sms'
import { smsApi } from '@frigear-nu/sms/api'
import { clearPairing, readPairing, writePairing } from '~/utils/device-store'
import type { StoredPairing } from '~/utils/device-store'
import type { SendOutcome } from '~/utils/outbox-loop'
import { SysgearSms } from '~/utils/sysgear-native'

// The paired phone: its pairing (server, device id, token), what the server last said about it (heartbeat), and the
// calls of `/api/sms/device/*` with its token. The token stays in this module, never in Nuxt state.

export interface DeviceState {
  /** The stored pairing was read. */
  ready: boolean
  server: string | null
  deviceId: string | null
  device: SmsDeviceDto | null
  numbers: SmsNumberDto[]
  queued: number
  lastHeartbeatAt: string | null
  /** The last heartbeat reached the server. `null` before the first. */
  online: boolean | null
  /** The server answered 401: the phone was revoked or deleted in the admin, and must be paired again. */
  revoked: boolean
}

let token: string | null = null

export function useDevice() {
  const state = useState<DeviceState>('sysgear-device', () => ({
    ready: false,
    server: null,
    deviceId: null,
    device: null,
    numbers: [],
    queued: 0,
    lastHeartbeatAt: null,
    online: null,
    revoked: false,
  }))
  const { isAndroid, isIos, platform } = useCapacitor()

  const paired = computed(() => !!state.value.server && !!state.value.deviceId)

  async function load() {
    if (state.value.ready) return
    const stored = await readPairing().catch(() => null)
    if (stored) adopt(stored)
    state.value.ready = true
  }

  function adopt(pairing: StoredPairing) {
    token = pairing.token
    state.value.server = pairing.server
    state.value.deviceId = pairing.deviceId
    state.value.revoked = false
    shareWithShortcuts()
  }

  /** iOS: hands the pairing to the app's Shortcuts actions (Keychain), with the line texts arrive on when known. */
  function shareWithShortcuts() {
    if (!isIos || !state.value.server || !token) return
    const number = state.value.numbers.find(line => line.canReceive && line.number)?.number ?? undefined
    SysgearSms.setShortcutAccess({ server: state.value.server, token, number }).catch(() => undefined)
  }

  /** A call to a device route with the phone's token. A 401 marks the phone as revoked. */
  async function call<T>(path: string, options: { method?: 'GET' | 'POST' | 'PATCH', body?: Record<string, unknown> } = {}): Promise<T> {
    if (!state.value.server || !token) throw new Error('This phone is not paired.')
    try {
      return await $fetch<T>(path, {
        ...options,
        baseURL: state.value.server,
        headers: { Authorization: `Bearer ${token}` },
        timeout: 20_000,
      })
    }
    catch (error) {
      if ((error as { statusCode?: number }).statusCode === 401) state.value.revoked = true
      throw error
    }
  }

  /** The phone's SIM lines (Android, with the phone permission); none elsewhere. */
  async function lines(): Promise<SmsDeviceLine[]> {
    if (!isAndroid) return []
    try {
      const permissions = await SysgearSms.checkPermissions()
      if (permissions.phone !== 'granted') return []
      return (await SysgearSms.listLines()).lines
    }
    catch {
      return []
    }
  }

  const devicePlatform = (): 'android' | 'ios' => (platform === 'ios' ? 'ios' : 'android')

  async function savePaired(server: string, result: SmsPairResultDto) {
    const pairing = { server, deviceId: result.device.id, token: result.token }
    await writePairing(pairing)
    adopt(pairing)
    state.value.device = result.device
    state.value.numbers = result.numbers
    state.value.online = true
    shareWithShortcuts()
  }

  /** Pairs with a code from a QR an admin showed (`purpose: 'pair'`). */
  async function pairWithCode(server: string, code: string) {
    const result = await $fetch<SmsPairResultDto>(smsApi.pair, {
      baseURL: server,
      method: 'POST',
      body: { code, platform: devicePlatform(), lines: await lines() },
      timeout: 20_000,
    })
    await savePaired(server, result)
    return result
  }

  /** Pairs as a signed-in admin (`sms:pair`), which adds a new phone named `name`. */
  async function pairAsAdmin(server: string, accessToken: string, name: string) {
    const result = await $fetch<SmsPairResultDto>(smsApi.pair, {
      baseURL: server,
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: { name, platform: devicePlatform(), lines: await lines() },
      timeout: 20_000,
    })
    await savePaired(server, result)
    return result
  }

  async function heartbeat(): Promise<SmsDeviceStateDto | null> {
    if (!paired.value) return null
    try {
      const result = await call<SmsDeviceStateDto>(smsApi.device.heartbeat, { method: 'POST', body: { platform: devicePlatform(), lines: await lines() } })
      state.value.device = result.device
      state.value.numbers = result.numbers
      shareWithShortcuts()
      state.value.queued = result.queued
      state.value.online = true
      state.value.lastHeartbeatAt = new Date().toISOString()
      return result
    }
    catch (error) {
      state.value.online = false
      throw error
    }
  }

  const claim = (limit: number) => call<SmsDeviceOutboxItemDto[]>(smsApi.device.claim, { method: 'POST', body: { limit } })

  async function report(id: string, outcome: SendOutcome): Promise<void> {
    await call<unknown>(smsApi.device.result(id), {
      method: 'POST',
      body: outcome.status === 'failed' ? { status: 'failed', error: outcome.error.slice(0, 500) } : { status: outcome.status },
    })
  }

  /** A text written on the phone: queued for one of its lines (`from`, a number or number id), sent like any other. */
  const send = (input: { to: string, body: string, from?: string }) => call<SendSmsResult>(smsApi.device.send, { method: 'POST', body: input })

  /** Changes what the phone offers, with an unlock code (spent by the call). */
  async function changeChannels(channels: Partial<SmsDeviceChannels>, unlockCode: string) {
    const device = await call<SmsDeviceDto>(smsApi.device.channels, { method: 'PATCH', body: { channels, unlockCode } })
    state.value.device = device
    return device
  }

  const registerPush = (body: { platform: 'android' | 'ios', token: string, provider: 'fcm' | 'apns', appId: string, locale?: string }) =>
    call<unknown>(smsApi.device.push, { method: 'POST', body })

  /** Forgets the pairing on this phone (the admin revokes it on the server). Stops the Android gateway. */
  async function forget() {
    if (isAndroid) await SysgearSms.stopGateway().catch(() => undefined)
    if (isIos) await SysgearSms.clearShortcutAccess().catch(() => undefined)
    await clearPairing()
    token = null
    state.value = { ready: true, server: null, deviceId: null, device: null, numbers: [], queued: 0, lastHeartbeatAt: null, online: null, revoked: false }
  }

  return {
    state: readonly(state),
    paired,
    load,
    pairWithCode,
    pairAsAdmin,
    heartbeat,
    claim,
    report,
    send,
    changeChannels,
    registerPush,
    forget,
    /** For the Android gateway service: the device token. */
    revealToken: () => token,
  }
}
