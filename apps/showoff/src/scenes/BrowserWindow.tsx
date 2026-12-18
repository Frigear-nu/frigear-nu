import type { CSSProperties, ReactNode } from 'react'
import { colors, fonts, SITE_HOST } from '../brand'
import { CONTENT_HEIGHT, WINDOW_WIDTH } from '../manifest'

/** The window is laid out at this size (manifest.ts, shared with the recorder); smaller windows scale it with a transform. */
export { CONTENT_HEIGHT, WINDOW_WIDTH }
export const CHROME_HEIGHT = 56
export const WINDOW_HEIGHT = CHROME_HEIGHT + CONTENT_HEIGHT
export const WINDOW_LEFT = (1920 - WINDOW_WIDTH) / 2
export const WINDOW_TOP = (1080 - WINDOW_HEIGHT) / 2

/** Long record ids (`evn_27f4…`) are cut short, so the URL bar reads like a real address. */
const shortIds = (path: string) => path.replace(/\b([a-z]{3}_)([0-9a-f]{5})[0-9a-f]{20,}/g, '$1$2…')

const Light = ({ color }: { color: string }) => (
  <div style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: color }} />
)

const Lock = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={colors.slate400} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
)

/** A browser window placed at the full-size position; `style` may add a transform. */
export const BrowserWindow = ({ path, children, style }: { path: string, children: ReactNode, style?: CSSProperties }) => (
  <div
    style={{
      position: 'absolute',
      left: WINDOW_LEFT,
      top: WINDOW_TOP,
      width: WINDOW_WIDTH,
      height: WINDOW_HEIGHT,
      borderRadius: 20,
      overflow: 'hidden',
      backgroundColor: colors.white,
      boxShadow: `0 50px 100px -30px rgba(76, 29, 149, 0.45), 0 18px 40px -20px rgba(15, 23, 42, 0.25), 0 0 0 1px rgba(76, 29, 149, 0.10)`,
      ...style,
    }}
  >
    <div
      style={{
        height: CHROME_HEIGHT,
        display: 'flex',
        alignItems: 'center',
        padding: '0 22px',
        gap: 10,
        backgroundColor: colors.slate50,
        borderBottom: `1px solid ${colors.slate200}`,
      }}
    >
      <Light color="#ff5f57" />
      <Light color="#febc2e" />
      <Light color="#28c840" />
      <div style={{ flex: 1, display: 'flex', justifyContent: 'center', paddingRight: 80 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            minWidth: 620,
            height: 36,
            padding: '0 18px',
            borderRadius: 10,
            backgroundColor: colors.white,
            border: `1px solid ${colors.slate200}`,
            fontFamily: fonts.sans,
            fontSize: 19,
            color: colors.slate800,
            whiteSpace: 'nowrap',
          }}
        >
          <Lock />
          <span style={{ fontWeight: 500 }}>{SITE_HOST}</span>
          <span style={{ color: colors.slate500, marginLeft: -10 }}>{path === '/' ? '' : shortIds(path)}</span>
        </div>
      </div>
    </div>
    <div style={{ position: 'relative', width: WINDOW_WIDTH, height: CONTENT_HEIGHT, overflow: 'hidden' }}>
      {children}
    </div>
  </div>
)
