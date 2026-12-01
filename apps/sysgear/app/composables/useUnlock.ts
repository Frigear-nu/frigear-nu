import type { SmsDeviceChannels } from '@frigear-nu/sms'
import { smsApi } from '@frigear-nu/sms/api'
import { parsePairPayload, sameServer } from '~/utils/pair-payload'

// The phone's settings are locked: crew hold the phone, admins change what it does. An admin unlocks them with an
// unlock QR (admin → SMS → Phones → Unlock) or by signing in on the phone, which gives a one-time code (10 minutes).
// The server spends the code on the first change (`PATCH /api/sms/device/channels`); that call also proves it, after
// which the settings stay unlocked on this phone for `UNLOCKED_MS`. Nothing of it is stored.

const UNLOCKED_MS = 10 * 60_000

interface UnlockState {
  /** A code not yet spent (unproven). */
  code: string | null
  /** The server accepted a code: unlocked until then (epoch ms). */
  verifiedUntil: number | null
}

export type UnlockError = 'wrong_server' | 'not_unlock_code' | 'invalid_qr' | 'needs_code'

export class UnlockFailure extends Error {
  constructor(public reason: UnlockError) {
    super(reason)
  }
}

export function useUnlock() {
  const state = useState<UnlockState>('sysgear-unlock', () => ({ code: null, verifiedUntil: null }))
  const device = useDevice()
  const now = useClock()

  const verified = computed(() => !!state.value.verifiedUntil && state.value.verifiedUntil > now.value)
  /** Settings can be changed: a code waits to be spent, or one was accepted a moment ago. */
  const unlocked = computed(() => verified.value || !!state.value.code)

  /** Reads an unlock QR. It must be an unlock code of the server this phone is paired with. */
  function fromQr(text: string) {
    const parsed = parsePairPayload(text, 'unlock')
    if (!parsed.ok) throw new UnlockFailure(parsed.error === 'wrong_purpose' ? 'not_unlock_code' : 'invalid_qr')
    if (!device.state.value.server || !sameServer(parsed.payload.server, device.state.value.server)) throw new UnlockFailure('wrong_server')
    state.value.code = parsed.payload.code
  }

  /** As a signed-in admin: asks the website for an unlock code (`POST /api/sms/unlock`, `sms:pair`). */
  async function fromAdmin(accessToken: string, server: string) {
    const deviceId = device.state.value.deviceId
    if (!deviceId || !device.state.value.server || !sameServer(server, device.state.value.server)) throw new UnlockFailure('wrong_server')
    const result = await $fetch<{ code: string }>(smsApi.unlock, {
      baseURL: device.state.value.server,
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: { deviceId },
      timeout: 20_000,
    })
    state.value.code = result.code
  }

  /** Spends the code on `channels` (`{}` changes nothing and only proves the code). */
  async function spend(channels: Partial<SmsDeviceChannels>) {
    const code = state.value.code
    if (!code) throw new UnlockFailure('needs_code')
    try {
      const updated = await device.changeChannels(channels, code)
      state.value.verifiedUntil = Date.now() + UNLOCKED_MS
      return updated
    }
    finally {
      // Spent, or refused (expired, used): either way it is gone.
      state.value.code = null
    }
  }

  /** Proves the unlock before a change on the phone itself (unpair, show the token). */
  async function verify() {
    if (verified.value) return
    await spend({})
  }

  function lock() {
    state.value = { code: null, verifiedUntil: null }
  }

  return {
    unlocked,
    verified,
    hasCode: computed(() => !!state.value.code),
    fromQr,
    fromAdmin,
    saveChannels: (channels: Partial<SmsDeviceChannels>) => spend(channels),
    verify,
    lock,
  }
}
