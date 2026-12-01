import type { FrigearIdMatch } from '#shared/types/frigear-id'
import type { ScanOutcome } from './useScanCheck'
import { FRIGEAR_ID_PREFIX } from './useScanModes'

/** The fewest characters a name search takes (the website's too). */
export const FRIGEAR_ID_SEARCH_MIN_LENGTH = 2

/**
 * Whether a typed value is an email or a name to search for, not a Frigear ID: not a signed code (`urn:frigear:id:…` or
 * a bare JWT) and not a Frigear ID number.
 */
export function isFrigearIdSearch(value: string) {
  const code = value.trim()
  if (!code || code.startsWith(FRIGEAR_ID_PREFIX) || /^\d+$/.test(code)) return false
  return !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(code)
}

const statusOf = (error: unknown): number | undefined => {
  const value = error as { statusCode?: number, status?: number } | null
  return value?.statusCode ?? value?.status
}
const codeOf = (error: unknown) => (error as { data?: { data?: { code?: unknown } } } | null)?.data?.data?.code

/**
 * Finds the people a typed email (exact, any case) or name may be, for staff who cannot scan the person's QR code
 * (`POST /api/account/id-code/search` on the website, wristband staff only: anyone else is told to scan the QR code).
 * Resolves the matches (at most 10), or an outcome for the result card when there are none or the search is refused
 * (never throws). Staff pick a match and verify it by its number, like a typed Frigear ID number.
 */
export function useFrigearIdSearch() {
  const { t } = useI18n()

  return async (value: string): Promise<{ matches: FrigearIdMatch[] } | { outcome: ScanOutcome }> => {
    const q = value.trim()
    const refused = (title: string, description?: string) => ({ outcome: { mode: 'frigear-id' as const, tone: 'error' as const, title, description } })
    if (q.length < FRIGEAR_ID_SEARCH_MIN_LENGTH) return refused(t('app.wallet.scan.search.tooShort'))
    try {
      const matches = await $fetch<FrigearIdMatch[]>('/api/account/id-code/search', { method: 'POST', body: { q } })
      if (!matches.length) return refused(t('app.wallet.scan.search.none'), t('app.wallet.scan.search.noneHint'))
      return { matches }
    }
    catch (error) {
      if (codeOf(error) === 'scan_required') return refused(t('app.wallet.scan.id.scanRequired'), t('app.wallet.scan.id.scanRequiredHint'))
      const status = statusOf(error)
      return refused(
        status === 403 ? t('app.wallet.scan.id.forbidden') : t('app.wallet.scan.search.failed'),
        status && status < 500 ? undefined : errorMessage(error, '') || undefined,
      )
    }
  }
}
