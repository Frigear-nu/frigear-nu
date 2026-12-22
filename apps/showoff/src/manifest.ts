/**
 * What the recorder (scripts/record.ts) writes to public/clips/manifest.json and the composition reads back, with the
 * sizes both sides must agree on. No React or Remotion here: the scripts import it too.
 */

export const FPS = 30

/** The recorded browser viewport, in CSS pixels. */
export const RECORD_SIZE = { width: 1920, height: 1080 }

/** The browser window the composition draws the page into; the page is scaled to its width. */
export const WINDOW_WIDTH = 1560
export const CONTENT_HEIGHT = Math.round(WINDOW_WIDTH * 9 / 16)

/** The camera arrives at (x, y) (0..1 of the page) with zoom `z` at clip frame `t`. */
export type CameraKey = { t: number, x: number, y: number, z: number }
/** The URL bar shows `path` from clip frame `t`. */
export type PathKey = { t: number, path: string }
/** Where a label sits around the cursor: right or left, below, above or level with it. */
export type NotePlace = 'rb' | 'lb' | 'ra' | 'la' | 'rm' | 'lm'
/** A feature label shown next to the cursor at (x, y) (0..1 of the page) from clip frame `t` to `until`. */
export type NoteKey = { t: number, until: number, x: number, y: number, text: string, place?: NotePlace }
/** Where an element was at clip frame `t` (0..1 of the page); the check-in phone is drawn over it. */
export type SpotKey = { t: number, x: number, y: number, w: number, h: number }
/** A page load edited out: playback jumps from clip frame `from` to `to`. */
export type CutKey = { from: number, to: number }

export type Track = { camera: CameraKey[], paths: PathKey[], notes: NoteKey[], spots: SpotKey[], cuts: CutKey[] }

export type ManifestEntry = Track & {
  durationInFrames: number
  /** Optional URL bar path, overriding the default in timeline.ts. */
  path?: string
}

/** The places the recorder tries for a label, in order of preference. */
export const NOTE_PLACES: NotePlace[] = ['rb', 'ra', 'lb', 'la', 'rm', 'lm']

/**
 * A label's size and its offsets from the cursor, in window pixels (27 px bold Public Sans). The recorder uses them to
 * pick the place that hides the least of the page, the composition to draw the label there.
 */
export const NOTE = { char: 15.5, padding: 64, height: 58, margin: 14, right: 34, left: 20, below: 22, above: 86, level: 31 }

export const noteWidth = (text: string) => NOTE.padding + text.length * NOTE.char

/** A label's top-left corner relative to the cursor for `place`, in window pixels. */
export const noteOffset = (place: NotePlace, width: number) => ({
  x: place[0] === 'r' ? NOTE.right : -NOTE.left - width,
  y: place[1] === 'b' ? NOTE.below : place[1] === 'a' ? -NOTE.above : -NOTE.level,
})

/** A kept piece of a clip: clip frames `from` to `to`, played from frame `at` of the edited clip. */
export type Segment = { from: number, to: number, at: number }

/**
 * The clip with its page loads edited out: the kept pieces, the edited length, and `toEdited`, which moves a clip
 * frame onto the edited timeline (a frame inside a cut lands on the cut point). Overlapping cuts merge.
 */
export const editClip = (durationInFrames: number, cuts: CutKey[]) => {
  const segments: Segment[] = []
  let from = 0
  let at = 0
  for (const cut of [...cuts].sort((a, b) => a.from - b.from)) {
    if (cut.from <= from) {
      from = Math.max(from, cut.to)
      continue
    }
    segments.push({ from, to: cut.from, at })
    at += cut.from - from
    from = cut.to
  }
  segments.push({ from, to: Math.max(from + 1, durationInFrames), at })
  const last = segments.at(-1)!
  const toEdited = (t: number) => {
    const segment = segments.find(s => t < s.to) ?? last
    return segment.at + Math.max(0, Math.min(t, segment.to) - segment.from)
  }
  return { segments, durationInFrames: last.at + last.to - last.from, toEdited }
}
