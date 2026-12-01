import { Capacitor } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'

// Where the phone keeps its pairing. The device token (`smd_…`) is the only credential, and it lives in secure storage
// (Keychain on iOS, Keystore on Android, `@aparajita/capacitor-secure-storage`). The server's origin and the device id
// are not secrets: they go in Preferences. In a desktop browser (`pnpm dev:sysgear`) the token falls back to
// localStorage: development only.

const TOKEN_KEY = 'sysgear.deviceToken'
const SERVER_KEY = 'sysgear.server'
const DEVICE_KEY = 'sysgear.deviceId'

export interface StoredPairing {
  server: string
  deviceId: string
  token: string
}

/**
 * The secure storage plugin on a device. Never resolve a promise with a Capacitor plugin itself: its proxy answers
 * every property, `then` too, so awaiting it calls a native `then()` that never settles (this hung pairing and the
 * app's start). It is handed back inside an object instead.
 */
async function secure() {
  if (!Capacitor.isNativePlatform()) return null
  const { SecureStorage } = await import('@aparajita/capacitor-secure-storage')
  return { getItem: (key: string) => SecureStorage.getItem(key), setItem: (key: string, value: string) => SecureStorage.setItem(key, value), removeItem: (key: string) => SecureStorage.removeItem(key) }
}

export async function readPairing(): Promise<StoredPairing | null> {
  const [server, deviceId] = await Promise.all([Preferences.get({ key: SERVER_KEY }), Preferences.get({ key: DEVICE_KEY })])
  if (!server.value || !deviceId.value) return null
  const storage = await secure()
  let token: string | null
  if (storage) {
    token = await storage.getItem(TOKEN_KEY).catch(() => null)
  }
  else {
    token = globalThis.localStorage?.getItem(TOKEN_KEY) ?? null
  }
  if (!token) return null
  return { server: server.value, deviceId: deviceId.value, token }
}

export async function writePairing(pairing: StoredPairing): Promise<void> {
  const storage = await secure()
  if (storage) await storage.setItem(TOKEN_KEY, pairing.token)
  else globalThis.localStorage?.setItem(TOKEN_KEY, pairing.token)
  await Preferences.set({ key: SERVER_KEY, value: pairing.server })
  await Preferences.set({ key: DEVICE_KEY, value: pairing.deviceId })
}

export async function clearPairing(): Promise<void> {
  const storage = await secure()
  if (storage) await storage.removeItem(TOKEN_KEY).catch(() => undefined)
  else globalThis.localStorage?.removeItem(TOKEN_KEY)
  await Preferences.remove({ key: SERVER_KEY })
  await Preferences.remove({ key: DEVICE_KEY })
}
