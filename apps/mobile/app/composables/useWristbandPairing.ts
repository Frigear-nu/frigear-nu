import { operationsApi } from '@frigear-nu/operations/api'
import type { OperationWristbandDto } from '@frigear-nu/operations/utils'
import type { ScanOutcome } from './useScanCheck'

/** What pairing a band came to, for the result card. */
export interface WristbandPairingOutcome extends Omit<ScanOutcome, 'mode' | 'identity'> {
  /** The band, when it was paired. */
  wristband?: OperationWristbandDto
  /** The website's error code (`wristband_active_exists` offers "Replace wristband"). */
  code?: string
  /** The value that is another band's: the station marks that field. */
  field?: 'number' | 'nfcUid'
}

export interface WristbandPairingInput {
  operationId: string
  userId: number
  /** The person's name, for the result card. */
  name: string
  number: string
  nfcUid: string | null
  /** Their active band at the operation becomes `lost`. */
  replace?: boolean
  /** Take the number and chip over from the bands that have them (staff saw whose they are): those are revoked. */
  force?: boolean
}

const statusOf = (error: unknown): number | undefined => {
  const value = error as { statusCode?: number, status?: number } | null
  return value?.statusCode ?? value?.status
}
/** The website's `apiError` data: `{ code, ...data }` under the error body's `data`. */
const dataOf = (error: unknown): Record<string, unknown> => {
  const body = (error as { data?: { data?: unknown } } | null)?.data?.data
  return body && typeof body === 'object' ? body as Record<string, unknown> : {}
}

/**
 * Pairs a festival wristband with a person at a station (`POST /api/admin/operations/:id/wristbands` on the website,
 * `operation-wristbands:pii`, `source: 'station'`): the person's user id from their verified Frigear ID, the number
 * written on the band and the chip's UID when the phone read it. Resolves the outcome for the result card, also when
 * the website refuses it (never throws). Staff see which value clashed, and may replace a band the person has already.
 */
export function useWristbandPairing() {
  const { t } = useI18n()

  return async (input: WristbandPairingInput): Promise<WristbandPairingOutcome> => {
    try {
      const wristband = await $fetch<OperationWristbandDto>(operationsApi.admin.wristbands(input.operationId), {
        method: 'POST',
        body: {
          userId: input.userId,
          number: input.number.trim(),
          ...(input.nfcUid ? { nfcUid: input.nfcUid } : {}),
          source: 'station',
          ...(input.replace ? { replace: true } : {}),
          ...(input.force ? { force: true } : {}),
        },
      })
      const details = [
        { label: t('app.wallet.pairing.person'), value: input.name },
        { label: t('app.wallet.wristband.number'), value: wristband.number },
      ]
      if (wristband.nfcUid) details.push({ label: t('app.wallet.wristband.chip'), value: t('app.wallet.wristband.chipLast4', { last4: wristband.nfcUid.slice(-4) }) })
      return {
        tone: 'success',
        title: input.replace ? t('app.wallet.pairing.result.replaced') : t('app.wallet.pairing.result.paired'),
        details,
        wristband,
      }
    }
    catch (error) {
      const status = statusOf(error)
      const data = dataOf(error)
      const code = typeof data.code === 'string' ? data.code : undefined
      if (code === 'wristband_active_exists') {
        return { tone: 'warning', code, title: t('app.wallet.pairing.result.activeExists', { name: input.name }), description: t('app.wallet.pairing.result.replaceHint') }
      }
      if (code === 'wristband_number_taken') return { tone: 'error', code, field: 'number', title: t('app.wallet.pairing.result.numberTaken'), description: t('app.wallet.pairing.result.takenHint') }
      if (code === 'wristband_nfc_taken') return { tone: 'error', code, field: 'nfcUid', title: t('app.wallet.pairing.result.nfcTaken'), description: t('app.wallet.pairing.result.takenHint') }
      if (data.reason === 'user_not_found') return { tone: 'error', title: t('app.wallet.pairing.result.userGone') }
      const title = code === 'not_configured'
        ? t('app.wallet.pairing.result.notConfigured')
        : status === 400
          ? t('app.wallet.pairing.result.invalid')
          : status === 404
            ? t('app.wallet.pairing.result.operationGone')
            : status === 401 || status === 403
              ? t('app.wallet.pairing.result.forbidden')
              : t('app.wallet.pairing.result.failed')
      return { tone: 'error', code, title, description: status && status < 500 ? undefined : errorMessage(error, '') || undefined }
    }
  }
}
