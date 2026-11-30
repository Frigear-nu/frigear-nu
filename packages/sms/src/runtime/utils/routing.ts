import type { SmsDevicePlatform, SmsNumberRuntime } from '../../types'
import { normalizeSmsNumber } from './phone'

// Which number a message goes out from. Pure, so the rules are unit tested; `sendSms` feeds it the numbers and
// providers of the moment.

/** A number with what routing needs to know about its provider and, for a phone's line, the phone. */
export type SmsRouteNumber = SmsNumberRuntime & {
  /** Whether its provider exists, is enabled and has its required settings. */
  providerReady: boolean
  /** Lower goes first, after the number's own priority. */
  providerPriority: number
  /** The phone of a line (`device` provider). */
  device?: {
    platform: SmsDevicePlatform | null
    online: boolean
    /** Paired and not revoked. */
    active: boolean
    notifySms: boolean
  } | null
  /** Bulk messages it sent in the last 30 minutes (phones only, when it matters). */
  recentBulk?: number
}

/**
 * One-off sources: a person answering (`inbox`) or the admin and the phone itself (`sms`). Every other named source
 * (a module's notifications, broadcasts, campaigns) is bulk: phones are throttled, and an iOS or offline phone is skipped.
 */
export const SMS_ONE_OFF_SOURCES: readonly string[] = ['sms', 'inbox']
/** Bulk sources that prefer API providers and only fall back to phones. */
export const SMS_API_FIRST_SOURCES: readonly string[] = ['sms-broadcast', 'campaigns']

/** Whether a source sends to many people at once (see `SMS_ONE_OFF_SOURCES`). */
export const smsIsBulkSource = (source: string | null | undefined): boolean => !!source && !SMS_ONE_OFF_SOURCES.includes(source)

export type SmsRouteRequest = {
  from?: string | null
  operationId?: string | null
  source?: string | null
  failover?: boolean
  /** Numbers tried before (failover): never again for this message. */
  tried?: readonly string[]
}

export type SmsRoute = {
  /** The numbers to try, in order. */
  candidates: SmsRouteNumber[]
  /** `from` named no usable number (and failover is off, or nothing else can send). */
  unknownFrom: boolean
  /** Phones were skipped only because they hit their bulk limit: try again later. */
  throttled: boolean
}

/** Whether `from` names this number: its id or its number. */
export function smsNumberMatches(number: Pick<SmsNumberRuntime, 'id' | 'number'>, from: string): boolean {
  if (number.id === from) return true
  const normalized = normalizeSmsNumber(from)
  return !!normalized && number.number === normalized
}

const isDevice = (number: SmsRouteNumber) => !!number.deviceId
const isIos = (number: SmsRouteNumber) => isDevice(number) && number.device?.platform === 'ios'

/** Whether a number can send at all: enabled, a send number, its provider ready, a phone paired. */
export function smsNumberUsable(number: SmsRouteNumber): boolean {
  if (!number.enabled || !number.canSend || !number.providerReady) return false
  if (isDevice(number)) return !!number.device?.active
  return !!number.number
}

const compare = (a: SmsRouteNumber, b: SmsRouteNumber) =>
  Number(b.isDefault) - Number(a.isDefault)
  || a.priority - b.priority
  || a.providerPriority - b.providerPriority
  || a.id.localeCompare(b.id)

/**
 * The numbers to try for a message, in order.
 *
 * - `from` (an id or a number) goes first; with `failover: false` it is the only one.
 * - Then automatic routing: the numbers of `operationId`, then those of no operation, then those of other operations;
 *   within each, the default number first, then by priority (lower first) and the provider's priority.
 * - A phone's line is used automatically only when the phone offers notify SMS (`channels.notifySms`).
 * - Bulk sources (every named source but `sms` and `inbox`) skip Android phones that are offline, and phones at their
 *   bulk limit (`rateLimit` per 30 minutes). `sms-broadcast` and campaigns put API providers before phones.
 * - iPhones (they send through a Shortcuts automation woken by email: slow, default line only, no delivery reports)
 *   come last in automatic routing, after every API number and Android phone, so they send only when nothing else
 *   could. Being woken by email, they count as reachable while offline. An explicit `from` may still pick one.
 * - Numbers in `tried` are left out.
 */
export function smsRoute(numbers: readonly SmsRouteNumber[], request: SmsRouteRequest): SmsRoute {
  const tried = new Set(request.tried ?? [])
  const source = request.source ?? ''
  const bulk = smsIsBulkSource(source)
  const apiFirst = SMS_API_FIRST_SOURCES.includes(source)
  const failover = request.failover !== false
  let throttled = false

  const explicit = request.from ? numbers.find(number => smsNumberMatches(number, request.from!)) : undefined
  const unknownFrom = !!request.from && (!explicit || !smsNumberUsable(explicit))

  const automatic = (number: SmsRouteNumber) => {
    if (!smsNumberUsable(number) || tried.has(number.id)) return false
    if (!isDevice(number)) return true
    if (!number.device?.notifySms) return false
    if (bulk && number.device.platform !== 'ios' && !number.device.online) return false
    if (bulk && number.rateLimit !== null && (number.recentBulk ?? 0) >= number.rateLimit) {
      throttled = true
      return false
    }
    return true
  }

  // The operation's numbers, then numbers of no operation, then other operations'. API-first sources put every phone
  // after every API number; iPhones go after everything else.
  const rank = (number: SmsRouteNumber) => {
    const operation = !number.operationId ? 1 : number.operationId === request.operationId ? 0 : 2
    if (isIos(number)) return 6 + operation
    return (apiFirst && isDevice(number) ? 3 : 0) + operation
  }

  const candidates: SmsRouteNumber[] = []
  if (explicit && smsNumberUsable(explicit) && !tried.has(explicit.id)) candidates.push(explicit)
  if (!request.from || failover) {
    const rest = numbers.filter(number => number !== explicit && automatic(number))
      .sort((a, b) => rank(a) - rank(b) || compare(a, b))
    candidates.push(...rest)
  }
  return { candidates, unknownFrom, throttled: throttled && !candidates.length }
}
