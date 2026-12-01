import type { Permission } from '@frigear-nu/auth/access'

/**
 * What the Wallet's scanner does, one tile and one page (`/wallet/scan/<mode>`) each: check someone's Frigear ID, an
 * event ticket at the door or a shift pass, pair a festival wristband with a person at a station (`wristband`: scan
 * their Frigear ID, tap their band, type its number), or see whose a tapped wristband is (`band-owner`).
 */
export type ScanMode = 'frigear-id' | 'ticket' | 'shift' | 'wristband' | 'band-owner'

/** The modes that check one scanned code (`useScanCheck`); the wristband modes are flows of their own. */
export type ScanCheckMode = Exclude<ScanMode, 'wristband' | 'band-owner'>

export interface ScanModeDefinition {
  id: ScanMode
  /** The website's permissions for it, all needed (the token carries each when its scope was granted). */
  permissions: readonly string[]
  icon: string
  /** Only on a phone that reads NFC chips. */
  nfc?: boolean
}

/** The scan modes in the order of the tiles. */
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
  // The same staff: tap a band to see whose it is (and revoke it), or pair it when nobody has it.
  { id: 'band-owner', permissions: ['operation-wristbands:pii', 'frigear-id:verify'], icon: 'i-lucide-nfc', nfc: true },
]

export const isScanCheckMode = (mode: ScanMode): mode is ScanCheckMode => mode !== 'wristband' && mode !== 'band-owner'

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
