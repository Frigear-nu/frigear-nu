import type { ReactNode } from 'react'
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { colors, softBackdrop } from '../brand'
import { MODULES } from '../timeline'

const GRID_START = 16
const STAGGER = 2.5
const CALLOUTS_AT = 140
const DOTS = [colors.violet600, colors.indigo500, colors.amber500]

const icon = (children: ReactNode) => (
  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke={colors.slate900} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
)

const CALLOUTS = [
  { text: 'Mobile app', icon: icon(
    <>
      <rect x="6" y="2" width="12" height="20" rx="3" />
      <path d="M11 18h2" />
    </>,
  ) },
  { text: 'Log in with frigear.nu (OAuth)', icon: icon(
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="M10.8 12.2 20 3M17 6l3 3M14 9l2 2" />
    </>,
  ) },
  { text: 'Open source', icon: icon(<path d="M8 6 2 12l6 6M16 6l6 6-6 6" />) },
]

export const ModuleGrid = () => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  const shown = MODULES.filter((_, i) => frame >= GRID_START + i * STAGGER + 4).length
  const headline = spring({ frame, fps, config: { damping: 200 } })
  const second = spring({ frame: frame - (GRID_START + MODULES.length * STAGGER), fps, config: { damping: 14, stiffness: 140 } })
  const dim = interpolate(frame, [CALLOUTS_AT - 10, CALLOUTS_AT + 10], [1, 0.55], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })

  return (
    <AbsoluteFill style={{ background: softBackdrop, alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 56 }}>
        <div
          style={{
            display: 'flex',
            gap: 26,
            fontSize: 92,
            fontWeight: 900,
            letterSpacing: -3,
            lineHeight: 1,
            opacity: headline,
            transform: `translateY(${interpolate(headline, [0, 1], [-30, 0])}px)`,
          }}
        >
          <span style={{ color: colors.violet700, fontVariantNumeric: 'tabular-nums' }}>
            {shown}
            {' '}
            modules.
          </span>
          <span
            style={{
              color: colors.slate900,
              opacity: second,
              transform: `scale(${interpolate(second, [0, 1], [0.7, 1])})`,
              display: 'inline-block',
            }}
          >
            One platform.
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', width: 6 * 272 + 5 * 14, gap: 14, opacity: dim }}>
          {MODULES.map((name, i) => {
            const pop = spring({ frame: frame - GRID_START - i * STAGGER, fps, config: { damping: 12, stiffness: 180 } })
            return (
              <div
                key={name}
                style={{
                  width: 272,
                  height: 62,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '0 20px',
                  borderRadius: 14,
                  backgroundColor: colors.white,
                  border: `1.5px solid ${colors.violet200}`,
                  boxShadow: '0 8px 20px -14px rgba(76, 29, 149, 0.45)',
                  fontSize: 25,
                  fontWeight: 600,
                  color: colors.slate800,
                  whiteSpace: 'nowrap',
                  transform: `scale(${pop})`,
                  opacity: interpolate(pop, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }),
                }}
              >
                <div style={{ width: 10, height: 10, borderRadius: 5, flexShrink: 0, backgroundColor: DOTS[i % DOTS.length] }} />
                {name}
              </div>
            )
          })}
        </div>

        <div style={{ display: 'flex', gap: 28, height: 110 }}>
          {CALLOUTS.map((callout, i) => {
            const enter = spring({ frame: frame - CALLOUTS_AT - i * 14, fps, config: { damping: 15, stiffness: 140 } })
            return (
              <div
                key={callout.text}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 20,
                  padding: '0 36px 0 22px',
                  borderRadius: 22,
                  backgroundColor: colors.violet700,
                  boxShadow: '0 24px 50px -20px rgba(76, 29, 149, 0.7)',
                  color: colors.white,
                  fontSize: 34,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  opacity: interpolate(enter, [0, 0.4], [0, 1], { extrapolateRight: 'clamp' }),
                  transform: `translateY(${interpolate(enter, [0, 1], [60, 0])}px)`,
                }}
              >
                <div style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: colors.amber400, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {callout.icon}
                </div>
                {callout.text}
              </div>
            )
          })}
        </div>
      </div>
    </AbsoluteFill>
  )
}
