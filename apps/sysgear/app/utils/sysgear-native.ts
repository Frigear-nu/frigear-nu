import { registerPlugin } from '@capacitor/core'
import type { PermissionState } from '@capacitor/core'

// The app's own native plugin `SysgearSms`: Kotlin on Android (`android/app/src/main/java/nu/frigear/sysgear/`), Swift
// on iOS (`ios/App/App/SysgearSmsPlugin.swift`). Not in a browser: guard calls with `useCapacitor().isNative`.

/** A SIM line (Android `SubscriptionManager`). `number` is empty when the SIM does not know its own number. */
export interface SimLine {
  subscriptionId: number
  number: string | null
  carrier: string | null
  /** SIM slot, from 0. */
  slot: number | null
}

/** What the gateway last did for a line, by subscription id. ISO dates. */
export interface LineActivity {
  subscriptionId: number
  lastSentAt: string | null
  lastSentTo: string | null
  lastReceivedAt: string | null
  lastReceivedFrom: string | null
}

export interface GatewayStatus {
  /** The foreground service runs. */
  running: boolean
  /** The last call to the server worked. */
  online: boolean
  lastClaimAt: string | null
  lastHeartbeatAt: string | null
  lastError: string | null
  /** Messages waiting, from the last heartbeat. */
  queued: number
  /** Received texts the server has not taken yet (offline), sent on the next round. */
  pendingInbound: number
  lines: LineActivity[]
}

export interface SmsPermissionStatus {
  /** SEND_SMS, RECEIVE_SMS (Android). Always granted on iOS: nothing to ask for. */
  sms: PermissionState
  /** READ_PHONE_STATE, READ_PHONE_NUMBERS: the SIM lines and their numbers (Android). */
  phone: PermissionState
  /** POST_NOTIFICATIONS: the foreground service's notification (Android 13+). */
  notifications: PermissionState
}

export type SmsPermission = keyof SmsPermissionStatus

export interface SysgearSmsPlugin {
  checkPermissions: () => Promise<SmsPermissionStatus>
  requestPermissions: (options?: { permissions: SmsPermission[] }) => Promise<SmsPermissionStatus>
  /** The phone's SIM lines. Empty on iOS (no API). */
  listLines: () => Promise<{ lines: SimLine[] }>
  /**
   * Android: keeps the server and device token (Keystore-encrypted) for the gateway service and starts it: it claims
   * and sends the outbox, reports results, posts received texts and sends heartbeats, also after a reboot.
   */
  startGateway: (options: { server: string, token: string, intervalSeconds?: number }) => Promise<void>
  /** Android: stops the service and forgets the server and token it kept. */
  stopGateway: () => Promise<void>
  /** Android: claims now (a push said messages are waiting). */
  wake: () => Promise<void>
  getStatus: () => Promise<GatewayStatus>
  /**
   * Assisted send: the SMS app's compose screen, filled in, for the holder to send. iOS answers what they did
   * (`sent` / `cancelled` / `failed`); Android only knows it opened (`unknown`).
   */
  compose: (options: { to: string, body: string }) => Promise<{ result: 'sent' | 'cancelled' | 'failed' | 'unknown' }>
  /**
   * iOS: keeps the server, device token and receive number in the Keychain (this device only) for the app's Shortcuts
   * actions (`ios/App/App/SysgearIntents.swift`), which run without the web view. The token never goes into a shortcut.
   */
  setShortcutAccess: (options: { server: string, token: string, number?: string }) => Promise<void>
  /** iOS: forgets what `setShortcutAccess` kept: the Shortcuts actions stop working. */
  clearShortcutAccess: () => Promise<void>
  /** iOS: opens the Shortcuts app. */
  openShortcuts: () => Promise<void>
}

export const SysgearSms = registerPlugin<SysgearSmsPlugin>('SysgearSms')
