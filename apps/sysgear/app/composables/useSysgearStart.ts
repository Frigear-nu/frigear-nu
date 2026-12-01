/**
 * What a paired phone does when the app starts and right after pairing: a heartbeat (lines, queue), the Android
 * gateway started (it asks for the SMS permissions the first time), push registered when the build has it.
 */
export async function useSysgearStart() {
  const device = useDevice()
  const gateway = useGateway()
  const push = usePushWake()
  if (!device.paired.value) return
  await device.heartbeat().catch(() => undefined)
  if (gateway.mode === 'native') await gateway.start().catch(error => console.warn('[sysgear] the gateway did not start', error))
  await push.register().catch(error => console.warn('[sysgear] push registration failed', error))
}
