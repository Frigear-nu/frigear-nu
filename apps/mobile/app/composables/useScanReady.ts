/**
 * What the scanner has to know before it can tell which modes this user has on this phone: their permissions
 * (`useAuthorization`) and whether the phone reads NFC chips. The pages open at once and show a skeleton until `ready`.
 */
export function useScanReady() {
  const authorization = useAuthorization()
  const nfc = useNfc()
  const ready = ref(false)
  const nfcSupported = ref(false)
  onMounted(async () => {
    const [supported] = await Promise.all([nfc.isSupported().catch(() => false), authorization.ensure().catch(() => null)])
    nfcSupported.value = supported
    ready.value = true
  })
  return { ready, nfcSupported }
}
