import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { colors, deepBackdrop } from '../brand'
import { Glow } from './Glow'

export const Intro = () => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  const logo = spring({ frame, fps, config: { damping: 11, stiffness: 110 } })
  const title = spring({ frame: frame - 28, fps, config: { damping: 18, stiffness: 120 } })
  const subtitle = spring({ frame: frame - 44, fps, config: { damping: 200 } })
  const underline = spring({ frame: frame - 54, fps, config: { damping: 200 } })

  return (
    <AbsoluteFill style={{ background: deepBackdrop, alignItems: 'center', justifyContent: 'center' }}>
      <Glow />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 36 }}>
        <Img
          src={staticFile('brand/logo-dark.png')}
          style={{
            width: 500,
            transform: `scale(${interpolate(logo, [0, 1], [0.4, 1])}) rotate(${interpolate(logo, [0, 1], [-10, 0])}deg)`,
            opacity: interpolate(logo, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
            filter: 'drop-shadow(0 20px 40px rgba(46, 16, 101, 0.5))',
          }}
        />
        <div
          style={{
            fontSize: 108,
            fontWeight: 900,
            letterSpacing: -3,
            color: colors.white,
            lineHeight: 1,
            transform: `translateY(${interpolate(title, [0, 1], [40, 0])}px)`,
            opacity: interpolate(title, [0, 0.5], [0, 1], { extrapolateRight: 'clamp' }),
          }}
        >
          The new frigear.nu
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
            opacity: subtitle,
            transform: `translateY(${interpolate(subtitle, [0, 1], [20, 0])}px)`,
          }}
        >
          <div style={{ fontSize: 44, fontWeight: 500, color: colors.violet100 }}>
            Built by volunteers, for volunteers
          </div>
          <div style={{ width: 220, height: 6, borderRadius: 3, backgroundColor: colors.amber500, transform: `scaleX(${underline})` }} />
        </div>
      </div>
    </AbsoluteFill>
  )
}
