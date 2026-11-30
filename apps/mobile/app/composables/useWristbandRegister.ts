import { operationsApi } from '@frigear-nu/operations/api'
import type { MyOperationWristbandDto } from '@frigear-nu/operations/utils'
import { translate } from '@frigear-nu/ui/translated'
import type { ScanOutcome } from './useScanCheck'

/** What adding a band came to, for the result card: the band when it was added. */
export interface WristbandOutcome extends Omit<ScanOutcome, 'mode' | 'identity'> {
  wristband?: MyOperationWristbandDto
}

const statusOf = (error: unknown): number | undefined => {
  const value = error as { statusCode?: number, status?: number } | null
  return value?.statusCode ?? value?.status
}
/** The website's `apiError` code, under the error body's `data`. */
const codeOf = (error: unknown): string | undefined => {
  const code = (error as { data?: { data?: { code?: unknown } } } | null)?.data?.data?.code
  return typeof code === 'string' ? code : undefined
}

/**
 * Links the user's own wristband (`POST /api/operations/me/wristbands` on the website): the printed number, and the
 * chip's UID when the phone read it. Resolves the outcome for the result card, also when the website refuses it (never
 * throws). A band that is someone else's, or a second band at the operation, is for staff to sort out.
 */
export function useWristbandRegister() {
  const { t, locale } = useI18n()

  return async (input: { operationId: string, number: string, nfcUid?: string | null }): Promise<WristbandOutcome> => {
    try {
      const wristband = await $fetch<MyOperationWristbandDto>(operationsApi.me.wristbands, {
        method: 'POST',
        body: { operationId: input.operationId, number: input.number.trim(), ...(input.nfcUid ? { nfcUid: input.nfcUid } : {}) },
      })
      const details = [
        { label: t('app.wallet.wristband.operation'), value: translate(wristband.operation.name, locale.value) },
        { label: t('app.wallet.wristband.number'), value: wristband.number },
      ]
      if (wristband.nfcUidLast4) details.push({ label: t('app.wallet.wristband.chip'), value: t('app.wallet.wristband.chipLast4', { last4: wristband.nfcUidLast4 }) })
      return { tone: 'success', title: t('app.wallet.wristband.result.added'), details, wristband }
    }
    catch (error) {
      const status = statusOf(error)
      const code = codeOf(error)
      const known: Record<string, [title: string, description?: string]> = {
        wristband_active_exists: [t('app.wallet.wristband.result.activeExists'), t('app.wallet.wristband.result.contactStaff')],
        wristband_taken: [t('app.wallet.wristband.result.taken'), t('app.wallet.wristband.result.contactStaff')],
        not_participating: [t('app.wallet.wristband.result.notParticipating')],
        rate_limited: [t('app.wallet.wristband.result.rateLimited')],
        not_configured: [t('app.wallet.wristband.result.notConfigured')],
      }
      const [title, description] = (code ? known[code] : undefined)
        ?? (status === 400
          ? [t('app.wallet.wristband.result.invalid')]
          : status === 401 || status === 403
            ? [t('app.wallet.wristband.result.forbidden')]
            : [t('app.wallet.wristband.result.failed'), errorMessage(error, '') || undefined])
      return { tone: 'error', title, description }
    }
  }
}
