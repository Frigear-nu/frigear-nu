import { FPS } from './manifest'

export { FPS }
export const WIDTH = 1920
export const HEIGHT = 1080

/** Frames each scene transition overlaps its neighbours. */
export const TRANSITION = 30
/** Frames two clips crossfade inside one browser window. */
export const CLIP_CROSSFADE = 20

export const CLIP_IDS = [
  'public-journey',
  'frigear-id',
  'crew-apply',
  'shifts',
  'dashboard-pass',
  'checkin-scan',
  'documents',
  'admin-crew',
  'admin-campaign',
  'admin-checkin',
  'admin-review',
  'admin-reply',
  'admin-access',
] as const

export type ClipId = (typeof CLIP_IDS)[number]

/** URL bar paths for placeholders; recorded clips carry their own paths in the manifest (from scripts/scenes.ts). */
export const CLIP_PATHS: Record<ClipId, string> = {
  'public-journey': '/en',
  'frigear-id': '/en/account/frigear-id',
  'crew-apply': '/en/crew/apply/summer-gathering-2027',
  'shifts': '/en/dashboard/crew',
  'dashboard-pass': '/en/dashboard',
  'checkin-scan': '/en/shifts/check-in',
  'documents': '/en/dashboard/documents',
  'admin-checkin': '/en/admin/events',
  'admin-crew': '/en/admin/operations',
  'admin-campaign': '/en/admin/campaigns',
  'admin-review': '/en/admin',
  'admin-reply': '/en/admin/inbox',
  'admin-access': '/en/admin/documents',
}

/** A clip in a scene; `caption` replaces the scene's caption while it plays. */
/** `then` swaps the caption partway through a clip, `at` frames in (for a clip that moves on to another feature). */
export type ClipSlot = { id: ClipId, frames: number, caption?: string, then?: { at: number, caption: string } }

const s = (seconds: number) => Math.round(seconds * FPS)

/**
 * Slot lengths follow the recorded clips (scripts/scenes.ts), which play at real speed: each ends about three seconds
 * after its last label appears, so it can be read before the camera pulls back. Re-recording a scene can change them.
 */
export const PUBLIC_CLIPS: ClipSlot[] = [{ id: 'public-journey', frames: 262 }]

/** The member side in one window: your ID, joining a crew, shifts, the pass and its check-in, the crew's documents. */
export const MEMBER_CLIPS: ClipSlot[] = [
  { id: 'frigear-id', frames: 111, caption: 'Your Frigear ID in your pocket' },
  { id: 'crew-apply', frames: 217, caption: 'Join a crew in a minute' },
  { id: 'shifts', frames: 182, caption: 'Pick and swap shifts' },
  { id: 'dashboard-pass', frames: 300, caption: 'Your shift pass, checked in at a glance' },
  { id: 'checkin-scan', frames: 131, caption: 'The lead scans it. Done.' },
  { id: 'documents', frames: 175, caption: 'Handbooks and documents for the crew' },
]

/** The admin side as one story: review applications, remind the crew, check guests in at the gate. */
export const ADMIN_CLIPS: ClipSlot[] = [
  { id: 'admin-crew', frames: 95, caption: 'Review crew applications' },
  { id: 'admin-campaign', frames: 186, caption: 'Remind the crew, see who got it' },
  { id: 'admin-checkin', frames: 170, caption: 'Check guests in at the gate' },
]

/** Board cut (board members and coordinators): a shorter member part, then a coordinator's day in the admin. */
export const BOARD_MEMBER_CLIPS: ClipSlot[] = [MEMBER_CLIPS[1]!, MEMBER_CLIPS[3]!, MEMBER_CLIPS[4]!]

export const BOARD_ADMIN_CLIPS: ClipSlot[] = [
  { id: 'admin-review', frames: 538, caption: 'What needs you today, one click away', then: { at: 228, caption: 'Plan shifts, see who is on now' } },
  { id: 'admin-reply', frames: 408, caption: 'One inbox for every message' },
  { id: 'admin-access', frames: 247, caption: 'Documents only the right people see' },
  ADMIN_CLIPS[1]!,
  ADMIN_CLIPS[2]!,
]

const total = (clips: ClipSlot[]) => clips.reduce((sum, clip) => sum + clip.frames, 0)

/** Nominal scene lengths; each scene starts where the previous one's nominal length ends. */
export const SCENES = {
  intro: s(3.5),
  public: total(PUBLIC_CLIPS),
  member: total(MEMBER_CLIPS),
  admin: total(ADMIN_CLIPS),
  platform: s(7),
  outro: s(4.5),
} as const

export const BOARD_SCENES = {
  intro: SCENES.intro,
  public: SCENES.public,
  member: total(BOARD_MEMBER_CLIPS),
  admin: total(BOARD_ADMIN_CLIPS),
  platform: SCENES.platform,
  outro: SCENES.outro,
} as const

const sum = (scenes: Record<string, number>) => Object.values(scenes).reduce((all, frames) => all + frames, 0)

export const TOTAL_FRAMES = sum(SCENES)
export const BOARD_TOTAL_FRAMES = sum(BOARD_SCENES)

export const MODULES = [
  'Auth', 'Users', 'Roles', 'Account', 'Admin', 'Menu',
  'Widgets', 'Dashboard', 'Notify', 'Email templates', 'Stripe', 'Subscriptions',
  'Payments', 'Events', 'Forms', 'Cookie consent', 'OAuth server', 'Preferences',
  'Push', 'Maps', 'Operations', 'Teams', 'Crew', 'Shifts',
  'Help center', 'Inbox', 'SMS', 'Short links', 'Campaigns', 'Documents',
  'Audit log', 'UI kit', 'Module kit', 'MCP',
]
