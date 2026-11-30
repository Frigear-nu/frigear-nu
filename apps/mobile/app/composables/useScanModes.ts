import type { Permission } from '@frigear-nu/auth/access'

/**
 * What the Wallet's scanner does: check someone's Frigear ID, an event ticket at the door or a shift pass, or pair a
 * festival wristband with a person at a station (`wristband`: scan their Frigear ID, tap their band, type its number).
 */
export type ScanMode = 'frigear-id' | 'ticket' | 'shift' | 'wristband'

/** The modes that check one scanned code (`useScanCheck`); `wristband` is a flow of its own (`WalletWristbandPairing`). */
export type ScanCheckMode = Exclude<ScanMode, 'wristband'>

export interface ScanModeDefinition {
  id: ScanMode
  /** The website's permissions for it, all needed (the token carries each when its scope was granted). */
  permissions: readonly string[]
  icon: string
}

/** The scan modes in the order of the mode switch. */
export const SCAN_MODES: readonly ScanModeDefinition[] = [
  // Crew and up (the website's `authorization.roles`).
  { id: 'frigear-id', permissions: ['frigear-id:verify'], icon: 'i-lucide-id-card' },
  // Event managers and up (@frigear-nu/events).
  { id: 'ticket', permissions: ['events:manage'], icon: 'i-lucide-ticket' },
  // Bar managers and up (@frigear-nu/shifts).
  { id: 'shift', permissions: ['shifts:checkin'], icon: 'i-lucide-calendar-check' },
  // Wristband staff (@frigear-nu/operations, coordinators and up on the website): verifies the person's Frigear ID,
  // then gives them the band.
  { id: 'wristband', permissions: ['operation-wristbands:pii', 'frigear-id:verify'], icon: 'i-lucide-watch' },
]

/**
 * Who may find a person by their typed Frigear ID number (the number under their QR code), email or name instead of
 * scanning the code: the website's wristband staff, as for adding a band by hand. Anyone else gets `scan_required`.
 */
export const FRIGEAR_ID_LOOKUP_PERMISSION = 'operation-wristbands:pii'

/** What a Frigear ID QR code holds before the signed code. */
export const FRIGEAR_ID_PREFIX = 'urn:frigear:id:'

/**
 * The scan modes the signed-in user may use. Only what the app shows: the website checks the permission on every scan.
 * The permissions are the website's, not registered in this app, so they are not in its `Permission` union.
 */
export function useScanModes() {
  const { can } = useAuthorization()
  const modes = computed(() => SCAN_MODES.filter(mode => mode.permissions.every(permission => can(permission as Permission))))
  return { modes, canScan: computed(() => modes.value.length > 0) }
}
