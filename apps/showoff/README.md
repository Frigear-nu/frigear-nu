# @frigear-nu/showoff

The showoff videos of the website, in two cuts: `Showoff` (about two minutes, members and volunteers) and
`ShowoffBoard` (about two and a half, for board members and coordinators: a short member part, then a coordinator's
day in the admin). Both are real screens of a local instance filled with invented demo data, recorded
with Playwright and composed in Remotion. Private, never deployed; the MP4 and clips are not committed.

## Make the video

Always from a **fresh, empty database**, never an everyday dev database. The seed refuses a database that holds any
non-demo user or was seeded before, and the site's database is `apps/website/.data` of whichever checkout you run in,
so a separate worktree is the easy way to keep it apart.

1. `apps/website/.env` with:
   ```
   NUXT_ACL_ADMINS=admin@showoff.test
   NUXT_TEAMS_SEED_ENABLED=true
   NUXT_NOTIFY_EMAIL_DRIVER=log
   ```
2. From the repo root, start the site on port 3045: `pnpm --filter @frigear-nu/website exec nuxt dev --port 3045`
3. `pnpm showoff:seed`: admin, 14 volunteers, events and tickets, an operation with crew and shifts (one running now),
   FAQ, documents, campaigns (one sent), inbox.
4. `pnpm showoff:record`: one clip per scene into `public/clips/` plus `manifest.json`. `--only <id>` re-records one
   scene, `--shots` takes a screenshot per scene instead.
5. `pnpm showoff:studio` to preview, `pnpm showoff:render` for both cuts: `out/showoff-en.mp4` and
   `out/showoff-board-en.mp4`.

To start over: stop the site, `pnpm showoff:seed --reset` (deletes only that checkout's demo database and KV), start the
site, seed again. If a seed stops after the shifts, `pnpm showoff:seed --content-only` adds the help center, lists and
inbox, and `pnpm showoff:seed --extras` adds the documents, campaigns, event tickets and live shift.

The check-in scenes need a shift that is running: the seed creates one from 30 minutes before seeding to four hours
after, so record within that window. `checkin-scan` and `admin-checkin` check someone in and `admin-review` approves an
application, so each records once per seed.

The check-in is shown from both sides. `dashboard-pass` ends on the volunteer's QR pass, and the composition draws the
lead's phone coming in over it (`src/scenes/ScanPhone.tsx`, placed with the recorder's `spot` action). `checkin-scan` is
the lead's own scanner page: it records in a browser with a fake camera (`camera: true` in the scene), a feed the
recorder makes from the volunteer's real pass QR, so the page scans it and checks them in with nothing typed. The
recorder saves the card as `public/clips/pass-qr.png`, which the phone shows.

## Where things are

- `scripts/scenes.ts`: what each clip shows (path, role, cursor moves, scrolls). Every `point` and `navigate` shows
  off one feature; give it a `note` only when the label says something the page and the caption do not. The camera stays wide unless a scene passes `zoom` of 1.35 or more for a
  real close-up (smaller zooms and short out-and-in moves are dropped on playback). The recorder writes the camera, URL and label
  tracks into the manifest; `src/scenes/ClipView.tsx` plays them back.
- Recording: Chrome's own screencast (every painted frame, with its time), encoded to a steady 30 fps H.264
  `public/clips/<id>.mp4`. Page loads are edited out: `navigate`, and `point` with `loads: true` (a tab, a day),
  mark the stretch from the click to the finished page (network quiet, no skeletons), and playback cross-fades over it.
- `scripts/seed.ts`, `scripts/config.ts`: the demo data and accounts (all invented, `@showoff.test`).
- `src/manifest.ts`: what the recorder writes and the composition reads (tracks, label sizes, the window size, the
  page-load edit), shared by both sides so they cannot drift apart.
- `src/timeline.ts`: scene lengths, captions, module names; `src/scenes/*`: the scenes. Clips play at real speed, page loads
  cut out, so after re-recording set each slot to its edited length (`pnpm showoff:slots` prints them), or it is cut
  short or freezes on its last frame.
- Music: `pnpm showoff:music` generates a calm background track per cut, timed to its scenes, into
  `public/music.mp3` (Showoff) and `public/music-board.mp3` (ShowoffBoard); run it again after changing a slot. To use
  a licensed track instead, put it at the same path. It plays at 60% and fades out at the end.
- Captions show for four seconds per clip, then slide away. A clip that moves on to another feature can change its
  caption partway through (`then` in `timeline.ts`).
- Labels: the recorder places each label where it hides the least of the page (open menus, dialogs and the pointed-at
  element first), after any click it makes, so a menu it opens stays readable.

Remotion is free for non-profits and teams of up to three; a company reusing this needs a Remotion licence.
