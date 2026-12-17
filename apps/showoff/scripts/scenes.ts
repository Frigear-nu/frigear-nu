import type { Page } from 'playwright'

export type Role = 'anon' | 'admin' | 'volunteer' | 'applicant'

export interface Scene {
  /** Clip id, as the composition knows it (`public/clips/<id>.mp4`). */
  id: string
  role: Role
  /** Path without the locale prefix; the recorder adds `/en`. `{name}` is filled from `.auth/ids.json` (seed). */
  path: string
  /** What happens on camera, after the page has loaded and settled. */
  play: (page: Page, act: Actions) => Promise<void>
  /** Other paths the clip navigates to, visited during warm-up so dev compiles stay off camera. */
  warm?: string[]
  /** Records with a fake camera that shows the volunteer's pass card sliding into view, for the check-in scanner. */
  camera?: boolean
}

export interface Actions {
  wait: (ms: number) => Promise<void>
  /** Smoothly scrolls the page by `dy` pixels over `ms`. */
  scroll: (dy: number, ms: number) => Promise<void>
  /** `note` is a short feature label shown by the cursor for `hold` ms; every point should show off a feature. */
  /** Eases the cursor onto the element (by text or selector), the camera zooming in with it, and optionally clicks. */
  /** `loads`: the click loads part of the page (a tab, a day); the loading is edited out of the clip. */
  point: (target: string, options?: { click?: boolean, loads?: boolean, ms?: number, zoom?: number, note?: string, hold?: number }) => Promise<boolean>
  /** Points at a link or button, clicks it and waits for the next page; the camera pulls back out on the way. */
  navigate: (target: string, options?: { ms?: number, zoom?: number, note?: string }) => Promise<boolean>
  /** Sets the camera zoom, onto `target` when given (1 = the whole page). */
  zoom: (z: number, target?: string) => Promise<boolean>
  /** Types into the focused field at a human pace. */
  type: (text: string) => Promise<void>
  /** Puts text into the focused field at once, the way a scanner or a paste does. */
  paste: (text: string) => Promise<void>
  /** Remembers where `target` is on the page now; the composition draws the check-in phone over it. */
  spot: (target: string) => Promise<void>
}

export const scenes: Scene[] = [
  // Public: the front page, then the next event: where and when, and its tickets. One path, no detours.
  {
    id: 'public-journey',
    role: 'anon',
    path: '/',
    warm: ['/events', '/events/summer-gathering-2027'],
    play: async (_page, a) => {
      await a.wait(400)
      await a.navigate('header a[href$="/events"] >> nth=0', { ms: 1000 })
      await a.wait(300)
      await a.navigate('a[href$="/events/summer-gathering-2027"]')
      await a.wait(1100)
      await a.scroll(480, 1200)
      await a.point('text=Weekend pass')
      await a.wait(1500)
    },
  },
  {
    id: 'frigear-id',
    role: 'volunteer',
    path: '/account/frigear-id',
    play: async (_page, a) => {
      await a.wait(600)
      await a.point('main svg >> nth=0', { note: 'One QR for tickets, shifts and the gate', zoom: 1.45, hold: 2800 })
      await a.wait(2000)
    },
  },
  // Volunteering: apply, then the shift calendar
  {
    id: 'crew-apply',
    role: 'applicant',
    path: '/crew/apply/summer-gathering-2027',
    play: async (page, a) => {
      await a.wait(600)
      if (await page.locator('textarea').count()) {
        await a.point('textarea >> nth=0', { click: true })
        await a.wait(300)
        await a.type('Tended bar at three festivals!')
      }
      await a.wait(300)
      await a.point('button:has-text("Submit")', { note: 'A coordinator approves you into a team' })
      await a.wait(2000)
    },
  },
  {
    id: 'shifts',
    role: 'volunteer',
    path: '/shifts',
    play: async (_page, a) => {
      await a.wait(600)
      await a.point('text=/On now|Today/ >> nth=0')
      await a.wait(1500)
      await a.point('text=Swaps >> nth=0', { click: true })
      await a.wait(1500)
    },
  },
  // Check-in: the volunteer opens their pass, the lead scans it
  {
    id: 'dashboard-pass',
    role: 'volunteer',
    path: '/dashboard',
    warm: ['/dashboard/crew/shifts/{assignmentId}'],
    play: async (_page, a) => {
      await a.wait(700)
      await a.point('text=On now')
      await a.wait(900)
      await a.navigate('text=Open shift and pass')
      await a.wait(400)
      await a.point('text=Show this to the lead', { zoom: 1.4 })
      // The lead's phone comes in over the QR here (drawn in the composition), scans it and leaves.
      await a.spot('img[alt="QR code to check in"]')
      await a.wait(4000)
    },
  },
  {
    id: 'checkin-scan',
    role: 'admin',
    path: '/shifts/check-in/{teamId}',
    camera: true,
    // The lead's side: the camera finds the volunteer's pass (a generated feed) and checks them in, nothing typed.
    play: async (page, a) => {
      await a.wait(400)
      await a.point('video >> nth=0', { ms: 1000 })
      await page.getByText(/Checked in/).first().waitFor({ timeout: 20_000 }).catch(() => console.warn('  ! the scanner did not check anyone in'))
      await a.wait(300)
      await a.point('text=/Checked in/ >> nth=0')
      await a.wait(1500)
    },
  },
  // Documents: open the crew handbook folder
  {
    id: 'documents',
    role: 'volunteer',
    path: '/dashboard/documents',
    play: async (_page, a) => {
      await a.wait(600)
      await a.navigate('text=Crew handbook')
      await a.wait(600)
      await a.point('text=Bar handbook 2027', { note: 'Always the latest version' })
      await a.wait(2000)
    },
  },
  // Board cut: the admin from a coordinator's day. The dashboard says what needs you, one click to act on it.
  {
    id: 'admin-review',
    role: 'admin',
    path: '/admin',
    warm: ['/admin/operations/{operationId}?tab=crew&status=applied', '/admin/operations/{operationId}?tab=shifts'],
    play: async (page, a) => {
      const shown = (text: string | RegExp) => page.getByText(text).first().waitFor({ timeout: 15_000 }).catch(() => console.warn(`  ! ${text} never showed`))
      await a.wait(500)
      await a.navigate('text=Crew applications to review', { ms: 1100 })
      const row = page.locator('tbody tr').filter({ hasText: 'Applied' }).first()
      await row.waitFor({ timeout: 15_000 }).catch(() => console.warn('  ! no application to approve'))
      await a.wait(300)
      const menu = row.locator('button').last()
      if (await menu.count()) {
        const id = `showoff-${Date.now()}`
        await menu.evaluate((el, v) => el.setAttribute('data-showoff', v), id)
        await a.point(`[data-showoff="${id}"]`, { click: true, ms: 900 })
        await a.wait(700)
        await a.point('text=Approve application', { click: true, ms: 800 })
        await shown(/^Approved/)
      }
      await a.wait(700)
      // Over to the Shifts tab of the same operation: who is on now, then a festival day full of shifts.
      await a.point(':is([role="tab"], a, button):text-is("Shifts")', { click: true, loads: true, ms: 900 })
      await shown('Working now')
      await a.wait(300)
      await a.point('text=Working now', { ms: 800 })
      await a.wait(900)
      await a.navigate('text=Festival shifts')
      await a.wait(500)
      await a.point('text=/5\\/8/')
      await a.wait(800)
      await a.point('button:has-text("Jan 24")', { click: true, loads: true, ms: 900 })
      await a.wait(500)
      await a.point('text=/^Main bar$/ >> nth=-1', { ms: 1100 })
      await a.wait(1500)
    },
  },
  {
    id: 'admin-reply',
    role: 'admin',
    path: '/admin/inbox',
    warm: ['/admin/inbox'],
    play: async (_page, a) => {
      await a.wait(600)
      await a.point('text=/^Messages from the contact form/', { note: 'Contact form, email, WhatsApp and Instagram in one inbox' })
      await a.wait(2000)
      await a.navigate('text=Volunteering')
      await a.wait(500)
      await a.point('textarea >> nth=0', { click: true, note: 'Answer as the team, or leave an internal note', hold: 2400 })
      await a.wait(300)
      await a.type('Of course! Apply together and pick the same team.')
      await a.wait(300)
      await a.point('text=Add to crew', { note: 'Turn a message into a crew member' })
      await a.wait(2000)
    },
  },
  {
    id: 'admin-access',
    role: 'admin',
    path: '/admin/documents',
    play: async (_page, a) => {
      await a.wait(600)
      await a.point('text=Who can see it')
      await a.wait(1500)
      await a.navigate('text="Board"')
      await a.wait(500)
      await a.point('text=Budget 2027', { note: 'Board papers only the board sees' })
      await a.wait(2000)
    },
  },
  // Admin, full window, as one story: review applications, remind the crew, check guests in at the gate
  {
    id: 'admin-crew',
    role: 'admin',
    path: '/admin/operations/{operationId}?tab=crew',
    play: async (_page, a) => {
      await a.wait(600)
      await a.point('text=Freja Lund')
      await a.wait(1500)
    },
  },
  {
    id: 'admin-campaign',
    role: 'admin',
    path: '/admin/campaigns',
    warm: ['/admin/campaigns/{campaignId}'],
    play: async (_page, a) => {
      await a.wait(600)
      await a.navigate('text=Shift reminder: Summer Gathering', { note: 'Email, SMS and push campaigns' })
      await a.wait(600)
      await a.point('text=/^Sent$/ >> nth=1')
      await a.wait(1500)
    },
  },
  {
    id: 'admin-checkin',
    role: 'admin',
    path: '/admin/events/{eventId}?tab=attendees',
    play: async (page, a) => {
      await a.wait(600)
      const row = page.locator('tbody tr').filter({ hasText: '—' }).first()
      const menu = row.locator('button').last()
      if (await menu.count()) {
        const id = `showoff-${Date.now()}`
        await menu.evaluate((el, v) => el.setAttribute('data-showoff', v), id)
        await a.point(`[data-showoff="${id}"]`, { click: true })
        await a.wait(800)
        await a.point('text=Check in attendee', { click: true, ms: 900 })
      }
      await a.wait(1500)
    },
  },
]
