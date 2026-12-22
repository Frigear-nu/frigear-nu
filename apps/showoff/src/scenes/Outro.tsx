import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion'
import { colors, deepBackdrop } from '../brand'
import { Glow } from './Glow'

export const Outro = () => {
  const frame = useCurrentFrame()
  const { fps, durationInFrames } = useVideoConfig()

  const logo = spring({ frame: frame - 4, fps, config: { damping: 12, stiffness: 110 } })
  const url = spring({ frame: frame - 22, fps, config: { damping: 16, stiffness: 130 } })
  const name = spring({ frame: frame - 38, fps, config: { damping: 200 } })
  const out = interpolate(frame, [durationInFrames - 12, durationInFrames], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })

  return (
    <AbsoluteFill style={{ background: colors.violet950 }}>
      <AbsoluteFill style={{ background: deepBackdrop, alignItems: 'center', justifyContent: 'center', opacity: out }}>
        <Glow />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 44 }}>
          <Img
            src={staticFile('brand/logo-dark.png')}
            style={{
              width: 440,
              transform: `scale(${interpolate(logo, [0, 1], [0.5, 1])})`,
              opacity: interpolate(logo, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
              filter: 'drop-shadow(0 20px 40px rgba(46, 16, 101, 0.5))',
            }}
          />
          <div
            style={{
              padding: '20px 44px',
              borderRadius: 999,
              backgroundColor: colors.white,
              color: colors.violet700,
              fontSize: 50,
              fontWeight: 700,
              letterSpacing: -0.5,
              boxShadow: '0 24px 60px -20px rgba(15, 23, 42, 0.6)',
              transform: `translateY(${interpolate(url, [0, 1], [40, 0])}px) scale(${interpolate(url, [0, 1], [0.9, 1])})`,
              opacity: interpolate(url, [0, 0.4], [0, 1], { extrapolateRight: 'clamp' }),
            }}
          >
            Coming soon
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 18,
              fontSize: 34,
              fontWeight: 800,
              letterSpacing: 10,
              textTransform: 'uppercase',
              color: colors.violet100,
              opacity: name,
            }}
          >
            <div style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.amber500 }} />
            Frigear
            <div style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.amber500 }} />
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  )
}
