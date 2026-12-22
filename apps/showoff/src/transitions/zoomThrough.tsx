import type { TransitionPresentation, TransitionPresentationComponentProps } from '@remotion/transitions'
import { AbsoluteFill, interpolate } from 'remotion'

type Props = Record<string, never>

/** The old scene pulls away while the new one comes forward over it, like a camera moving through. */
const ZoomThrough = ({ children, presentationDirection, presentationProgress: p }: TransitionPresentationComponentProps<Props>) => {
  const entering = presentationDirection === 'entering'
  const scale = entering ? interpolate(p, [0, 1], [1.12, 1]) : interpolate(p, [0, 1], [1, 0.88])
  const blur = entering ? interpolate(p, [0, 0.7], [8, 0], { extrapolateRight: 'clamp' }) : interpolate(p, [0.3, 1], [0, 6], { extrapolateLeft: 'clamp' })
  return (
    <AbsoluteFill style={{ transform: `scale(${scale})`, opacity: entering ? interpolate(p, [0, 0.6], [0, 1], { extrapolateRight: 'clamp' }) : 1, filter: `blur(${blur}px)` }}>
      {children}
    </AbsoluteFill>
  )
}

export const zoomThrough = (): TransitionPresentation<Props> => ({ component: ZoomThrough, props: {} })
