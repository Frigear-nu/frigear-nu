// Phone numbers are stored and compared in E.164 (`+4512345678`). Nothing guesses a country: a number without a
// country code is refused, so no organisation default creeps into the package.

const E164 = /^\+[1-9]\d{6,14}$/

/** A number in E.164, or `null` when it is not one. Spaces, dashes, dots and brackets are dropped; `00` reads as `+`. */
export function normalizeSmsNumber(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let cleaned = value.trim().replace(/[\s\-.()]/g, '')
  if (cleaned.startsWith('00')) cleaned = `+${cleaned.slice(2)}`
  return E164.test(cleaned) ? cleaned : null
}

/** An outbound sender is an international number or a 1–11 character alphanumeric sender ID. */
export function normalizeSmsSender(value: unknown): string | null {
  const number = normalizeSmsNumber(value)
  if (number) return number
  if (typeof value !== 'string') return null
  const name = value.trim()
  return /^(?=.*[a-z])[a-z0-9 ]{1,11}$/i.test(name) ? name : null
}

/** Whether a value is a number in E.164 once cleaned up. */
export const isSmsNumber = (value: unknown): boolean => normalizeSmsNumber(value) !== null

/** A number with all but its last four digits hidden (`+45••••5678`), for logs. */
export function maskSmsNumber(value: string): string {
  if (value.length <= 7) return value
  return `${value.slice(0, 3)}${'•'.repeat(Math.max(0, value.length - 7))}${value.slice(-4)}`
}

/** The default bulk limit of a phone: Android allows 30 messages per 30 minutes per app unless raised with adb. */
export const SMS_DEVICE_DEFAULT_RATE_LIMIT = 30

/** The adb command that raises Android's limit (`sms_outgoing_check_max_count`) on a phone. */
export const smsAndroidRateLimitCommand = (count: number) => `adb shell settings put global sms_outgoing_check_max_count ${count}`
