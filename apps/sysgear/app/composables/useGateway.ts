import { createOutboxLoop } from '~/utils/outbox-loop'
import type { OutboxLoop, OutboxTick, SendOutcome } from '~/utils/outbox-loop'
import { SysgearSms } from '~/utils/sysgear-native'
import type { GatewayStatus, SmsPermissionStatus } from '~/utils/sysgear-native'

// Sending and receiving on this phone.
// - Android: the native gateway (a foreground service of the app's `SysgearSms` plugin) claims and sends the outbox
//   with the SIM cards, reports the results, posts received texts and sends heartbeats, also with the app closed.
// - iOS: no API sends a text on its own. "Send waiting messages" claims the queue and opens the compose sheet for
//   each, filled in (assisted send); the holder taps Send. Receiving goes through a Shortcuts automation.
// - A browser: neither (development and screenshots).

export type GatewayMode = 'native' | 'assisted' | 'none'

let assisted: OutboxLoop | null = null

export function useGateway() {
  const { isAndroid, isIos } = useCapacitor()
  const device = useDevice()
  const mode: GatewayMode = isAndroid ? 'native' : isIos ? 'assisted' : 'none'

  const status = useState<GatewayStatus | null>('sysgear-gateway-status', () => null)
  const permissions = useState<SmsPermissionStatus | null>('sysgear-gateway-permissions', () => null)
  const lastTick = useState<OutboxTick | null>('sysgear-gateway-tick', () => null)
  const sending = useState('sysgear-gateway-sending', () => false)

  /** Every Android permission the gateway needs is granted (always true elsewhere). */
  const allowed = computed(() => mode !== 'native' || (permissions.value?.sms === 'granted' && permissions.value?.phone === 'granted'))

  async function checkPermissions() {
    if (mode !== 'native') return null
    permissions.value = await SysgearSms.checkPermissions()
    return permissions.value
  }

  async function requestPermissions() {
    if (mode !== 'native') return null
    permissions.value = await SysgearSms.requestPermissions({ permissions: ['sms', 'phone', 'notifications'] })
    return permissions.value
  }

  async function refreshStatus() {
    if (mode !== 'native') return null
    status.value = await SysgearSms.getStatus()
    return status.value
  }

  /** Starts (or restarts with the current pairing) the Android gateway, asking for permissions first. */
  async function start() {
    if (mode !== 'native') return
    const server = device.state.value.server
    const token = device.revealToken()
    if (!server || !token) return
    const granted = await requestPermissions()
    if (granted?.sms !== 'granted') return
    await SysgearSms.startGateway({ server, token })
    await refreshStatus()
  }

  /** Claims now: a push said messages are waiting. */
  async function wake() {
    if (mode === 'native') await SysgearSms.wake().catch(() => undefined)
  }

  function assistedLoop(): OutboxLoop {
    if (assisted) return assisted
    assisted = createOutboxLoop({
      claim: limit => device.claim(limit),
      async send(item): Promise<SendOutcome> {
        const { result } = await SysgearSms.compose({ to: item.to, body: item.body })
        if (result === 'sent') return { status: 'sent' }
        return { status: 'failed', error: result === 'cancelled' ? 'cancelled_on_phone' : 'compose_failed' }
      },
      report: (id, outcome) => device.report(id, outcome),
    }, { limit: 5 })
    assisted.onTick(tick => (lastTick.value = tick))
    return assisted
  }

  /** iOS: claims what waits for this phone and opens the compose sheet for each message, one after the other. */
  async function sendWaiting(): Promise<OutboxTick | null> {
    if (mode !== 'assisted' || sending.value) return null
    sending.value = true
    try {
      const tick = await assistedLoop().runOnce()
      await device.heartbeat().catch(() => undefined)
      return tick
    }
    finally {
      sending.value = false
    }
  }

  return {
    mode,
    status: readonly(status),
    permissions: readonly(permissions),
    allowed,
    lastTick: readonly(lastTick),
    sending: readonly(sending),
    checkPermissions,
    requestPermissions,
    refreshStatus,
    start,
    wake,
    sendWaiting,
  }
}
