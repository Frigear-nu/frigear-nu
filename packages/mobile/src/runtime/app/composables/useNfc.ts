import { isNfcError, nfcIsSupported, readNfcTagId, type ReadNfcTagIdOptions } from '../../shared/nfc'
import { useCapacitor } from './useCapacitor'

export { NfcError, isNfcError, nfcTagIdToHex, type NfcErrorCode, type ReadNfcTagIdOptions } from '../../shared/nfc'

/**
 * Reads NFC tags with `@capgo/capacitor-nfc` (install it in the app and set `mobile.nfc`, so `frigear-mobile native`
 * adds the iOS entitlement and usage description):
 *
 * - `isSupported()`: whether this phone can read tags; `false` in a browser and without the plugin.
 * - `readTagId(options)`: the id (UID) of the next tag held to the phone, uppercase hex, or `null` when cancelled.
 *   Rejects with an `NfcError` (`unsupported`, `disabled`, `denied`, `unreadable`).
 */
export function useNfc() {
  const capacitor = useCapacitor()
  const plugin = () => capacitor.load('nfc').catch(() => null)
  return {
    isSupported: async (): Promise<boolean> => nfcIsSupported(await plugin()),
    readTagId: async (options?: ReadNfcTagIdOptions): Promise<string | null> => readNfcTagId(await plugin(), options),
    isNfcError,
  }
}
