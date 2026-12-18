import { AbsoluteFill, Freeze, Img, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { colors, fonts } from '../brand'
import { useClip, useClips } from '../clips'
import type { CameraKey, NotePlace, Segment } from '../clips'
import { CLIP_PATHS } from '../timeline'
import type { ClipId } from '../timeline'
import { CONTENT_HEIGHT, NOTE, noteOffset, noteWidth, WINDOW_WIDTH as CONTENT_WIDTH } from '../manifest'
import { ScanPhone } from './ScanPhone'

/** Clips play at real speed; a slot is sized to its clip (timeline.ts), so nothing is sped up or cut short. */
const MAX_RATE = 1

const Placeholder = ({ id, caption }: { id: ClipId, caption?: string }) => (
  <AbsoluteFill
    style={{
      background: `radial-gradient(80% 70% at 20% 0%, ${colors.violet200} 0%, transparent 60%),
        radial-gradient(70% 70% at 100% 100%, ${colors.indigo100} 0%, transparent 60%),
        linear-gradient(160deg, ${colors.violet50} 0%, ${colors.white} 100%)`,
    }}
  >
    <div
      style={{
        height: 76,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 48px',
        backgroundColor: 'rgba(255, 255, 255, 0.85)',
        borderBottom: `1px solid ${colors.violet100}`,
      }}
    >
      <Img src={staticFile('brand/logo.png')} style={{ height: 40 }} />
      <div style={{ display: 'flex', gap: 16 }}>
        {[90, 110, 80, 120].map((w, i) => (
          <div key={i} style={{ width: w, height: 14, borderRadius: 7, backgroundColor: colors.violet100 }} />
        ))}
        <div style={{ width: 120, height: 36, marginTop: -11, borderRadius: 10, backgroundColor: colors.violet600 }} />
      </div>
    </div>
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 28 }}>
      <div
        style={{
          fontFamily: fonts.mono,
          fontSize: 24,
          color: colors.violet700,
          backgroundColor: colors.white,
          border: `1px solid ${colors.violet200}`,
          borderRadius: 999,
          padding: '8px 22px',
        }}
      >
        {id}
      </div>
      {caption && (
        <div style={{ fontSize: 56, fontWeight: 800, color: colors.slate900, letterSpacing: -1, maxWidth: 1100, textAlign: 'center' }}>
          {caption}
        </div>
      )}
      <div style={{ display: 'flex', gap: 28, marginTop: 24 }}>
        {[0, 1, 2].map(i => (
          <div
            key={i}
            style={{
              width: 300,
              height: 180,
              borderRadius: 18,
              backgroundColor: colors.white,
              boxShadow: '0 10px 30px -12px rgba(76, 29, 149, 0.25)',
              padding: 22,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ height: 70, borderRadius: 10, background: `linear-gradient(135deg, ${colors.violet300}, ${colors.indigo400})`, opacity: 0.6 + i * 0.15 }} />
            <div style={{ width: '70%', height: 14, borderRadius: 7, backgroundColor: colors.slate200 }} />
            <div style={{ width: '45%', height: 14, borderRadius: 7, backgroundColor: colors.slate100 }} />
          </div>
        ))}
      </div>
    </div>
  </AbsoluteFill>
)

/** Frames over which the page after an edited-out load fades in over the page before it. */
const CUT_FADE = 9

/**
 * The recorded clip with its page loads edited out: each kept piece plays from its own start, holds its last frame,
 * and the next piece fades in over it. The last piece holds its last frame to the end of the slot.
 */
const EditedVideo = ({ src, segments }: { src: string, segments: Segment[] }) => {
  const frame = useCurrentFrame()
  return (
    <>
      {segments.map((segment, i) => {
        const length = segment.to - segment.from
        const isLast = i === segments.length - 1
        return (
          <Sequence key={segment.from} from={segment.at} durationInFrames={isLast ? undefined : length + CUT_FADE} layout="none">
            <AbsoluteFill style={{ opacity: i === 0 ? 1 : interpolate(frame - segment.at, [0, CUT_FADE], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) }}>
              <Freeze frame={Math.max(0, length - 2)} active={f => f >= length - 2}>
                <OffthreadVideo src={src} muted startFrom={segment.from} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              </Freeze>
            </AbsoluteFill>
          </Sequence>
        )
      })}
    </>
  )
}

/** Highest speed-up used to fit a longer clip into its slot. */
export const clipRate = (durationInFrames: number | undefined, slot: number) =>
  durationInFrames ? Math.min(MAX_RATE, Math.max(1, durationInFrames / slot)) : 1

/** Longest camera move, in clip frames. */
const MOVE = 50
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

const cameraAt = (keys: CameraKey[], f: number): CameraKey => {
  let cur: CameraKey = { t: 0, x: 0.5, y: 0.5, z: 1 }
  for (const key of keys) {
    if (f >= key.t) {
      cur = key
      continue
    }
    const start = Math.max(cur.t, key.t - MOVE)
    if (f <= start) break
    const p = easeInOut((f - start) / (key.t - start))
    // Between far-apart targets the camera eases out a little on the way, so the move reads as one calm sweep.
    const dip = Math.min(Math.min(cur.z, key.z) - 1, Math.hypot(key.x - cur.x, key.y - cur.y) * 0.9)
    const z = cur.z + (key.z - cur.z) * p - Math.max(0, dip) * Math.sin(Math.PI * p)
    return { t: f, x: cur.x + (key.x - cur.x) * p, y: cur.y + (key.y - cur.y) * p, z }
  }
  return cur
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/**
 * One clip fitted to `slot` frames: played up to MAX_RATE faster when longer, frozen on its last frame when shorter.
 * The camera follows the recorded keyframes (zooming onto what the cursor does) and eases back out at the slot end.
 */
export const ClipView = ({ id, slot, caption, useCamera = true }: { id: ClipId, slot: number, caption?: string, useCamera?: boolean }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const { video } = useClip(id)

  const rate = clipRate(video?.durationInFrames, slot)
  const lastFrame = video ? Math.max(0, Math.floor((video.durationInFrames - 2) / rate)) : 0

  let cam: CameraKey = { t: 0, x: 0.5, y: 0.5, z: 1 }
  if (video && useCamera) {
    cam = cameraAt(video.camera, Math.min(frame, lastFrame) * rate)
    // Ease back to the whole page over the last frames, so the cut to the next clip starts wide.
    const out = easeInOut(interpolate(frame, [slot - 36, slot - 6], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }))
    cam = { ...cam, z: cam.z + (1 - cam.z) * out }
  }
  else if (!video) {
    cam = { ...cam, z: interpolate(frame, [0, slot], [1, 1.05], { extrapolateRight: 'clamp' }) }
  }
  // Keep the zoomed page filling the window: the focus point moves toward the centre as far as the edges allow.
  const tx = clamp(0.5 - cam.x * cam.z, 1 - cam.z, 0) * CONTENT_WIDTH
  const ty = clamp(0.5 - cam.y * cam.z, 1 - cam.z, 0) * CONTENT_HEIGHT

  const f = Math.min(frame, lastFrame) * rate

  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: `translate(${tx}px, ${ty}px) scale(${cam.z})`, transformOrigin: '0 0' }}>
        {video
          ? <EditedVideo src={video.src} segments={video.segments} />
          : <Placeholder id={id} caption={caption} />}
      </AbsoluteFill>
      {useCamera && video?.notes.map(note => (
        <Note
          key={`${note.t}-${note.text}`}
          text={note.text}
          place={note.place}
          left={tx + note.x * CONTENT_WIDTH * cam.z}
          top={ty + note.y * CONTENT_HEIGHT * cam.z}
          frame={(f - note.t) / rate}
          length={(note.until - note.t) / rate}
          fps={fps}
        />
      ))}
      {useCamera && video?.spots.map(spot => (
        <ScanPhone
          key={spot.t}
          left={tx + (spot.x + spot.w / 2) * CONTENT_WIDTH * cam.z}
          top={ty + (spot.y + spot.h / 2) * CONTENT_HEIGHT * cam.z}
          size={spot.w * CONTENT_WIDTH * cam.z}
          frame={(f - spot.t) / rate}
          fps={fps}
        />
      ))}
    </AbsoluteFill>
  )
}

/** A feature label that springs out next to the cursor and fades after `length` frames. */
const Note = ({ text, place, left, top, frame, length, fps }: { text: string, place?: NotePlace, left: number, top: number, frame: number, length: number, fps: number }) => {
  if (frame < 0 || frame > length + 12) return null
  const enter = spring({ frame, fps, config: { damping: 14, stiffness: 160 } })
  const exit = interpolate(frame, [length, length + 12], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  // The recorder picks the side that hides the least of the page. If that side does not fit in the window (the camera
  // can differ from the recording), the label takes the other side, and in the end it is clamped inside the window.
  const width = noteWidth(text)
  const fitsRight = left + noteOffset('rb', width).x + width <= CONTENT_WIDTH - NOTE.margin
  const fitsLeft = left + noteOffset('lb', width).x >= NOTE.margin
  const preferLeft = place ? place[0] === 'l' : !fitsRight
  const flip = preferLeft ? fitsLeft || !fitsRight : !fitsRight && fitsLeft
  let vertical = place ? place[1] : 'b'
  if (vertical === 'b' && top + NOTE.below + NOTE.height > CONTENT_HEIGHT - NOTE.margin) vertical = 'a'
  if (vertical === 'a' && top - NOTE.above < NOTE.margin) vertical = 'b'
  const above = vertical === 'a'
  const offset = noteOffset(`${flip ? 'l' : 'r'}${vertical}` as NotePlace, width)
  const x = clamp(left + offset.x, NOTE.margin, CONTENT_WIDTH - NOTE.margin - width)
  const y = clamp(top + offset.y, NOTE.margin, CONTENT_HEIGHT - NOTE.margin - NOTE.height)
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        maxWidth: CONTENT_WIDTH - NOTE.margin * 2,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '12px 22px 12px 16px',
        borderRadius: 14,
        backgroundColor: colors.violet700,
        color: colors.white,
        fontFamily: fonts.sans,
        fontSize: 27,
        fontWeight: 700,
        letterSpacing: -0.2,
        whiteSpace: 'nowrap',
        boxShadow: '0 18px 40px -14px rgba(46, 16, 101, 0.65), 0 0 0 3px rgba(255, 255, 255, 0.9)',
        transform: `translateY(${interpolate(enter, [0, 1], [14, 0])}px) scale(${interpolate(enter, [0, 1], [0.8, 1])})`,
        transformOrigin: `${above ? 'bottom' : vertical === 'm' ? 'center' : 'top'} ${flip ? 'right' : 'left'}`,
        opacity: Math.min(interpolate(enter, [0, 0.4], [0, 1], { extrapolateRight: 'clamp' }), exit),
      }}
    >
      <div style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.amber400 }} />
      {text}
    </div>
  )
}

/** The URL bar path of a clip at frame `frame` of its slot, following the pages it navigated to. */
export const usePathAt = () => {
  const clips = useClips()
  return (id: ClipId, frame: number, slot: number) => {
    const info = clips.find(clip => clip.id === id)
    const base = info?.path ?? CLIP_PATHS[id]
    const video = info?.video
    if (!video) return base
    const f = frame * clipRate(video.durationInFrames, slot)
    return video.paths.filter(p => p.t <= f).at(-1)?.path ?? base
  }
}
