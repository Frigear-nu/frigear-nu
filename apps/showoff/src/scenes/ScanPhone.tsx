import { Img, interpolate, spring, staticFile } from 'remotion'
import { colors, fonts } from '../brand'
import { CONTENT_HEIGHT } from './BrowserWindow'

/** How long the phone is on screen, in frames: in, scan, checked in, out. */
export const SCAN_FRAMES = 118
const SCANNED = 52
const LEAVE = 94

const clampTo = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/**
 * The lead's phone coming in over the volunteer's QR pass (at `left`/`top`, `size` window pixels wide): its camera
 * view shows the pass, a scan line sweeps it, the screen turns green with "Checked in", and the phone leaves again.
 * The other side of the same check-in is the next clip, the lead's own scanner page.
 */
export const ScanPhone = ({ left, top, size, frame, fps }: { left: number, top: number, size: number, frame: number, fps: number }) => {
  if (frame < 0 || frame > SCAN_FRAMES) return null
  const height = Math.min(CONTENT_HEIGHT * 0.78, clampTo(size * 1.3, 300, 440) * 2.05)
  const width = height / 2.05
  const enter = spring({ frame, fps, config: { damping: 16, stiffness: 110 } })
  const leave = interpolate(frame, [LEAVE, SCAN_FRAMES], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const away = (1 - enter) + leave * leave
  const bob = Math.sin(frame / 9) * 4 * enter * (1 - leave)
  const scanned = spring({ frame: frame - SCANNED, fps, config: { damping: 12, stiffness: 170 } })
  const sweep = interpolate(frame, [16, SCANNED - 4], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const ring = interpolate(frame, [SCANNED, SCANNED + 22], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  // The viewfinder sits a little above the middle of the screen, over the pass.
  const finder = width * 0.74
  const screenPad = width * 0.045
  const finderTop = height * 0.4 - finder / 2

  return (
    <div
      style={{
        position: 'absolute',
        // Held a little to the right of the pass, so the QR on the page and the phone's view of it are both in sight,
        // and kept inside the window.
        left: left + size * 0.35 - width / 2,
        top: clampTo(top - finderTop - finder / 2 - screenPad, 24, CONTENT_HEIGHT - height * 0.75),
        width,
        height,
        transform: `translate(${away * width * 0.5}px, ${away * height * 0.9 + bob}px) rotate(${-3 + away * 10}deg) scale(${1 + scanned * 0.02 - scanned * scanned * 0.02})`,
        transformOrigin: '50% 80%',
        borderRadius: width * 0.16,
        background: 'linear-gradient(145deg, #2b2b31, #0d0d10)',
        padding: screenPad,
        boxShadow: '0 50px 90px -30px rgba(15, 10, 40, 0.65), 0 0 0 2px rgba(255, 255, 255, 0.08) inset',
      }}
    >
      <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: width * 0.12, overflow: 'hidden', background: 'radial-gradient(90% 60% at 50% 40%, #3a3c47 0%, #1a1b21 100%)' }}>
        <div style={{ position: 'absolute', top: width * 0.04, left: '50%', width: width * 0.28, height: width * 0.075, marginLeft: -width * 0.14, borderRadius: 999, backgroundColor: '#000' }} />
        <div style={{ position: 'absolute', top: width * 0.17, width: '100%', textAlign: 'center', fontFamily: fonts.sans, fontWeight: 700, fontSize: width * 0.065, color: colors.white }}>
          Check in
        </div>
        <div style={{ position: 'absolute', left: (width - 2 * screenPad - finder) / 2, top: finderTop - screenPad, width: finder, height: finder }}>
          <Img src={staticFile('clips/pass-qr.png')} style={{ position: 'absolute', inset: finder * 0.1, width: finder * 0.8, height: finder * 0.8, borderRadius: finder * 0.05 }} />
          {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => (
            <div
              key={`${x}${y}`}
              style={{
                position: 'absolute',
                left: x ? undefined : 0,
                right: x ? 0 : undefined,
                top: y ? undefined : 0,
                bottom: y ? 0 : undefined,
                width: finder * 0.2,
                height: finder * 0.2,
                borderColor: scanned > 0.1 ? '#4ade80' : colors.white,
                borderStyle: 'solid',
                borderWidth: 0,
                [`border${y ? 'Bottom' : 'Top'}Width`]: 5,
                [`border${x ? 'Right' : 'Left'}Width`]: 5,
                [`border${y ? 'Bottom' : 'Top'}${x ? 'Right' : 'Left'}Radius`]: finder * 0.06,
              }}
            />
          ))}
          {sweep > 0 && sweep < 1 && (
            <div
              style={{
                position: 'absolute',
                left: finder * 0.06,
                right: finder * 0.06,
                top: finder * (0.08 + 0.84 * sweep),
                height: 4,
                borderRadius: 2,
                backgroundColor: colors.violet400,
                boxShadow: `0 0 18px 6px ${colors.violet500}`,
              }}
            />
          )}
        </div>
        <div style={{ position: 'absolute', bottom: width * 0.16, width: '100%', textAlign: 'center', fontFamily: fonts.sans, fontWeight: 600, fontSize: width * 0.05, color: 'rgba(255, 255, 255, 0.75)', opacity: 1 - scanned }}>
          Point at a QR pass
        </div>
        {frame >= SCANNED && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: width * 0.05,
              backgroundColor: `rgba(22, 163, 74, ${0.92 * Math.min(1, scanned * 1.4)})`,
            }}
          >
            <div
              style={{
                width: width * 0.34,
                height: width * 0.34,
                borderRadius: '50%',
                backgroundColor: colors.white,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transform: `scale(${scanned})`,
              }}
            >
              <svg width="60%" height="60%" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#16a34a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </div>
            <div style={{ fontFamily: fonts.sans, fontWeight: 800, fontSize: width * 0.09, color: colors.white, opacity: scanned }}>Checked in</div>
          </div>
        )}
        {ring > 0 && ring < 1 && (
          <div style={{ position: 'absolute', left: '50%', top: '45%', width: width * 2 * ring, height: width * 2 * ring, marginLeft: -width * ring, marginTop: -width * ring, borderRadius: '50%', border: `4px solid rgba(255, 255, 255, ${0.7 * (1 - ring)})` }} />
        )}
      </div>
    </div>
  )
}
