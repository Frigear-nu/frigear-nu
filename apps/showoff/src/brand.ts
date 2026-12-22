import { loadFont } from '@remotion/google-fonts/PublicSans'

const { fontFamily } = loadFont('normal', {
  weights: ['400', '500', '600', '700', '800', '900'],
  subsets: ['latin'],
})

export const fonts = {
  sans: `${fontFamily}, system-ui, sans-serif`,
  mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
}

export const colors = {
  violet50: '#f5f3ff',
  violet100: '#ede9fe',
  violet200: '#ddd6fe',
  violet300: '#c4b5fd',
  violet400: '#a78bfa',
  violet500: '#8b5cf6',
  violet600: '#7c3aed',
  violet700: '#6d28d9',
  violet800: '#5b21b6',
  violet900: '#4c1d95',
  violet950: '#2e1065',
  indigo100: '#e0e7ff',
  indigo400: '#818cf8',
  indigo500: '#6366f1',
  indigo600: '#4f46e5',
  amber300: '#fcd34d',
  amber400: '#fbbf24',
  amber500: '#f59e0b',
  slate50: '#f8fafc',
  slate100: '#f1f5f9',
  slate200: '#e2e8f0',
  slate300: '#cbd5e1',
  slate400: '#94a3b8',
  slate500: '#64748b',
  slate700: '#334155',
  slate800: '#1e293b',
  slate900: '#0f172a',
  white: '#ffffff',
}

/** Shown in the URL bar. The new site is not live yet; the outro says "Coming soon". */
export const SITE_HOST = 'frigear.nu'

/** Soft violet backdrop behind the browser window. */
export const softBackdrop = `radial-gradient(120% 90% at 15% 10%, ${colors.violet200} 0%, transparent 55%),
  radial-gradient(100% 80% at 90% 95%, ${colors.indigo100} 0%, transparent 60%),
  linear-gradient(135deg, ${colors.violet50} 0%, ${colors.violet100} 100%)`

/** Deep brand backdrop for intro and outro. */
export const deepBackdrop = `radial-gradient(90% 80% at 50% 35%, ${colors.violet600} 0%, ${colors.violet800} 50%, ${colors.violet950} 100%)`
