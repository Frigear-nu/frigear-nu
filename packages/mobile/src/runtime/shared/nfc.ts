import type { ListenerHandle, NfcPluginLike } from './native'

// Reading the id (UID) of an NFC tag with `@capgo/capacitor-nfc`, apart from Nuxt so it can be tested with a fake
// plugin. `useNfc()` hands it the plugin, or `null` in a browser and when the plugin is not installed.

/**
 * Why a tag could not be read: `unsupported` (no NFC on this device, a browser, or the plugin not installed),
 * `disabled` (NFC is off in the settings, Android), `denied` (the system refused the reading session, on iOS a missing
 * NFC entitlement), `unreadable` (a tag was read but had no id).
 */
export type NfcErrorCode = 'unsupported' | 'disabled' | 'denied' | 'unreadable'

export class NfcError extends Error {
  readonly code: NfcErrorCode
  constructor(code: NfcErrorCode, message?: string, options?: { cause?: unknown }) {
    super(message ?? `NFC: ${code}`, options)
    this.name = 'NfcError'
    this.code = code
  }
}

export const isNfcError = (error: unknown, code?: NfcErrorCode): error is NfcError =>
  error instanceof NfcError && (code === undefined || error.code === code)

/** A tag id's bytes as uppercase hex without separators (`04A224B2C35E80`), `''` for none. */
export function nfcTagIdToHex(bytes: readonly number[] | undefined): string {
  return (bytes ?? []).map(byte => (byte & 0xFF).toString(16).padStart(2, '0')).join('').toUpperCase()
}

/** Whether the device can read tags: the plugin is there and the phone has NFC (it may still be turned off). */
export async function nfcIsSupported(plugin: NfcPluginLike | null): Promise<boolean> {
  if (!plugin) return false
  try {
    return (await plugin.isSupported()).supported
  }
  catch {
    return false
  }
}

export interface ReadNfcTagIdOptions {
  /** iOS: the text of the system sheet ("Hold your wristband near the top of the phone"). */
  alertMessage?: string
  /** Stops reading: the promise resolves `null`. Android has no sheet of its own, so the page offers a cancel button. */
  signal?: AbortSignal
  /** Stops reading after this many milliseconds (resolves `null`). Default: no limit (iOS times out after 60 s). */
  timeout?: number
}

const errorCode = (error: unknown) => (error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '')

/**
 * Reads one tag and resolves its id as uppercase hex, or `null` when reading was cancelled (the iOS sheet closed, the
 * signal aborted, the timeout passed). Rejects with an `NfcError` when the phone cannot read tags; other plugin errors
 * are passed on. On iOS a tag reader session (`NFCTagReaderSession`) reads tags without NDEF data too.
 */
export async function readNfcTagId(plugin: NfcPluginLike | null, options: ReadNfcTagIdOptions = {}): Promise<string | null> {
  if (!plugin || !(await nfcIsSupported(plugin))) throw new NfcError('unsupported')
  const status = await plugin.getStatus().then(answer => answer.status, () => 'NFC_OK' as const)
  if (status === 'NO_NFC') throw new NfcError('unsupported')
  if (status === 'NFC_DISABLED') throw new NfcError('disabled')
  if (options.signal?.aborted) return null

  return new Promise<string | null>((resolve, reject) => {
    const handles: Promise<ListenerHandle>[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    let settled = false
    let started = false

    const finish = (outcome: () => void, stop = true) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      for (const handle of handles) void handle.then(listener => listener.remove()).catch(() => {})
      // iOS closes its session after the first tag; Android keeps reading until told to stop.
      if (stop && started) void plugin.stopScanning().catch(() => {})
      outcome()
    }
    const onAbort = () => finish(() => resolve(null))

    // The plugin keeps events nobody listened to and hands them to the next listener: one from an earlier read arrives
    // before this session started, and is ignored.
    handles.push(plugin.addListener('nfcEvent', (event) => {
      if (!started) return
      const id = nfcTagIdToHex(event.tag?.id)
      finish(() => (id ? resolve(id) : reject(new NfcError('unreadable'))))
    }))
    handles.push(plugin.addListener('nfcSessionEnd', () => {
      if (started) finish(() => resolve(null), false)
    }))
    options.signal?.addEventListener('abort', onAbort, { once: true })
    if (options.timeout) timer = setTimeout(onAbort, options.timeout)

    plugin.startScanning({ iosSessionType: 'tag', invalidateAfterFirstRead: true, alertMessage: options.alertMessage })
      .then(() => {
        started = true
        // Cancelled while the session was starting: stop it now.
        if (settled) void plugin.stopScanning().catch(() => {})
      })
      .catch((error: unknown) => finish(() => reject(errorCode(error) === 'NO_NFC' ? new NfcError('denied', (error as Error).message, { cause: error }) : error), false))
  })
}
