import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { colors } from '../brand'

/** How long a caption stays up before it slides away, so it does not sit over the picture the whole scene. */
const HOLD = 4 * 30
const LEAVE = 16

/** Lower-third caption, bottom-left: amber accent bar and white text on a dark translucent pill. Shown for HOLD frames. */
export const Caption = ({ text, delay = 12 }: { text: string, delay?: number }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const leave = interpolate(frame, [delay + HOLD, delay + HOLD + LEAVE], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  if (leave === 0) return null
  const enter = spring({ frame: frame - delay, fps, config: { damping: 18, stiffness: 140 } }) * leave
  const bar = spring({ frame: frame - delay - 6, fps, config: { damping: 200 } })

  return (
    <div
      style={{
        position: 'absolute',
        left: 120,
        bottom: 84,
        zIndex: 10,
        display: 'flex',
        alignItems: 'center',
        gap: 22,
        padding: '22px 40px 22px 26px',
        borderRadius: 20,
        backgroundColor: 'rgba(15, 23, 42, 0.9)',
        boxShadow: '0 20px 50px -18px rgba(15, 23, 42, 0.6)',
        transform: `translateX(${interpolate(enter, [0, 1], [-160, 0])}px)`,
        opacity: interpolate(enter, [0, 0.4], [0, 1], { extrapolateRight: 'clamp' }),
      }}
    >
      <div
        style={{
          width: 8,
          height: 52,
          borderRadius: 4,
          backgroundColor: colors.amber500,
          transform: `scaleY(${bar})`,
        }}
      />
      <div style={{ color: colors.white, fontSize: 44, fontWeight: 700, letterSpacing: -0.5, whiteSpace: 'nowrap' }}>
        {text}
      </div>
    </div>
  )
}
