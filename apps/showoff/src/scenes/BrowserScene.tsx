import type { ReactNode } from 'react'
import { AbsoluteFill, Easing, interpolate, Sequence, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { softBackdrop } from '../brand'
import { CLIP_CROSSFADE } from '../timeline'
import type { ClipSlot } from '../timeline'
import { BrowserWindow } from './BrowserWindow'
import { Caption } from './Caption'
import { ClipView, usePathAt } from './ClipView'

/** Frames on each side of a clip change during which the window pulls back. */
const PULL = 24
/** How far the window pulls back between clips. */
const PULL_DEPTH = 0.04

const FadeIn = ({ children, skip }: { children: ReactNode, skip: boolean }) => {
  const frame = useCurrentFrame()
  const opacity = skip ? 1 : interpolate(frame, [0, CLIP_CROSSFADE], [0, 1], { extrapolateRight: 'clamp' })
  return <AbsoluteFill style={{ opacity }}>{children}</AbsoluteFill>
}

/**
 * Clips played one after another inside one browser window on the soft backdrop. Between clips the window pulls
 * back a little and comes forward again, like a camera stepping out and in.
 * The last clip runs on to the end of the scene, so the scene's exit transition never shows an empty window.
 */
export const BrowserScene = ({ clips, caption, enter = false }: { clips: ClipSlot[], caption?: string, enter?: boolean }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const pathAt = usePathAt()

  const starts = clips.map((_, i) => clips.slice(0, i).reduce((sum, clip) => sum + clip.frames, 0))
  let current = 0
  starts.forEach((start, i) => {
    if (frame >= start + CLIP_CROSSFADE / 2) current = i
  })
  const clip = clips[current]!
  const path = pathAt(clip.id, frame - starts[current]!, clip.frames)

  const pop = enter ? spring({ frame, fps, config: { damping: 18, stiffness: 110 } }) : 1
  let scale = interpolate(pop, [0, 1], [0.86, 1])
  const lift = interpolate(pop, [0, 1], [60, 0])
  for (const start of starts.slice(1)) {
    const centre = start + CLIP_CROSSFADE / 2
    scale -= PULL_DEPTH * interpolate(frame, [centre - PULL, centre, centre + PULL], [0, 1, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.inOut(Easing.cubic),
    })
  }

  // Captions change at a clip start, or partway through a clip (`then`); the same caption carries on across clips.
  const cues = clips.flatMap((c, i) => [
    { from: starts[i]!, text: c.caption ?? caption },
    ...(c.then ? [{ from: starts[i]! + c.then.at, text: c.then.caption }] : []),
  ])
  const cueIndex = cues.reduce((found, cue, i) => (frame >= cue.from ? i : found), 0)
  const shownCaption = cues[cueIndex]?.text
  let captionFrom = cues[cueIndex]?.from ?? 0
  for (let i = cueIndex - 1; i >= 0 && cues[i]!.text === shownCaption; i--) captionFrom = cues[i]!.from

  return (
    <AbsoluteFill style={{ background: softBackdrop }}>
      <BrowserWindow
        path={path}
        style={{ transform: `translateY(${lift}px) scale(${scale})`, opacity: interpolate(pop, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }) }}
      >
        {clips.map((c, i) => {
          const isLast = i === clips.length - 1
          const slot = isLast ? c.frames + 30 : c.frames + CLIP_CROSSFADE
          return (
            <Sequence key={c.id} from={starts[i]} durationInFrames={isLast ? undefined : slot}>
              <FadeIn skip={i === 0}>
                <ClipView id={c.id} slot={slot} caption={c.caption ?? caption} />
              </FadeIn>
            </Sequence>
          )
        })}
      </BrowserWindow>
      {shownCaption && (
        <Sequence key={`${captionFrom}-${shownCaption}`} from={captionFrom}>
          <Caption text={shownCaption} />
        </Sequence>
      )}
    </AbsoluteFill>
  )
}
