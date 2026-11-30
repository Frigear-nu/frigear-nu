import { relativeTime } from '~/utils/relative-time'

/**
 * The phone's live status for the screen that shows it (Home, SMS): a heartbeat to the server and the gateway's state
 * now, every 15 seconds while the page shows and whenever its tab is entered again. Call it in a page's setup.
 */
export function usePhoneStatus() {
  const { locale } = useI18n()
  const device = useDevice()
  const gateway = useGateway()
  const now = useClock()
  const refreshing = ref(false)

  async function refresh() {
    refreshing.value = true
    try {
      await Promise.allSettled([device.heartbeat(), gateway.refreshStatus(), gateway.checkPermissions()])
    }
    finally {
      refreshing.value = false
    }
  }

  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    void refresh()
    timer = setInterval(() => void refresh(), 15_000)
  })
  onBeforeUnmount(() => clearInterval(timer))
  onTabEnter(() => void refresh())

  const state = device.state
  /** `null` while the first answer is outstanding. */
  const online = computed(() => gateway.mode === 'native' ? (gateway.status.value ? gateway.status.value.online : null) : state.value.online)
  const lastSeen = computed(() => relativeTime(gateway.status.value?.lastClaimAt ?? state.value.lastHeartbeatAt, now.value, locale.value))
  const serverHost = computed(() => (state.value.server ? new URL(state.value.server).host : ''))
  /** Android: SMS cannot run until the phone allows it, or its gateway service is stopped. */
  const smsBlocked = computed(() => gateway.mode === 'native'
    && (!gateway.allowed.value || (!!gateway.status.value && !gateway.status.value.running)))

  return { state, online, lastSeen, serverHost, smsBlocked, refreshing, refresh }
}
