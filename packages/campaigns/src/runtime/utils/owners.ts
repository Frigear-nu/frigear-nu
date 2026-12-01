import type { CampaignContent, CampaignOwnerAudience, CampaignOwnerDefinition, CampaignSendChannel, CampaignTrigger, Translated } from '../../types'
import { translatedTexts } from './delivery'

// Pure parts of managed campaigns (no server imports), shared by the server, the admin form and the unit tests: the
// time of a message relative to its owner's date, an owner audience's grants, and the `{{event.name}}` variables.

// --- Relative dates --------------------------------------------------------------------------------------------------

/** Why a relative message waits for staff instead of going out on its own. */
export type CampaignHoldReason = 'late' | 'not_live' | 'no_date'

/**
 * Where a relative message stands now: `scheduled` at `scheduledAt`, or `held` with the reason. A time already passed
 * holds it unless `ifLate` is `send` (it then goes out now); an owner that is not live, or has no such date, holds it.
 */
export function campaignRelativeState(
  trigger: Extract<CampaignTrigger, { type: 'relative' }>,
  anchor: Date | string | null | undefined,
  options: { now: Date, live?: boolean },
): { status: 'scheduled', scheduledAt: Date } | { status: 'held', scheduledAt: Date | null, reason: CampaignHoldReason } {
  const at = anchor ? new Date(anchor) : null
  if (!at || Number.isNaN(at.getTime())) return { status: 'held', scheduledAt: null, reason: 'no_date' }
  const scheduledAt = new Date(at.getTime() + trigger.offsetMinutes * 60_000)
  if (options.live === false) return { status: 'held', scheduledAt, reason: 'not_live' }
  if (scheduledAt.getTime() > options.now.getTime()) return { status: 'scheduled', scheduledAt }
  return trigger.ifLate === 'send' ? { status: 'scheduled', scheduledAt: options.now } : { status: 'held', scheduledAt, reason: 'late' }
}

/**
 * A relative message that came due, checked against its owner once more (its date may have moved without the owner
 * saying so): `null` to send it now, or what it becomes instead. It waits for a later date, holds when the owner is not
 * live or has no such date, and holds when the date moved earlier past its time (unless `ifLate: 'send'`).
 */
export function campaignRelativeRecheck(
  trigger: Extract<CampaignTrigger, { type: 'relative' }>,
  anchor: Date | string | null | undefined,
  options: { now: Date, scheduledAt: Date | null, live?: boolean },
): { status: 'scheduled' | 'held', scheduledAt: Date | null } | null {
  const at = anchor ? new Date(anchor) : null
  if (!at || Number.isNaN(at.getTime())) return { status: 'held', scheduledAt: null }
  const due = new Date(at.getTime() + trigger.offsetMinutes * 60_000)
  if (options.live === false) return { status: 'held', scheduledAt: due }
  if (due.getTime() > options.now.getTime()) return { status: 'scheduled', scheduledAt: due }
  if (trigger.ifLate !== 'send' && options.scheduledAt && due.getTime() < options.scheduledAt.getTime() - 60_000) return { status: 'held', scheduledAt: due }
  return null
}

/** An offset in minutes as a whole number of days, hours or minutes before (`-`) or after the date. */
export function campaignOffsetParts(offsetMinutes: number): { amount: number, unit: 'days' | 'hours' | 'minutes', direction: 'before' | 'after' } {
  const direction = offsetMinutes < 0 ? 'before' : 'after'
  const minutes = Math.abs(offsetMinutes)
  if (minutes && minutes % 1440 === 0) return { amount: minutes / 1440, unit: 'days', direction }
  if (minutes && minutes % 60 === 0) return { amount: minutes / 60, unit: 'hours', direction }
  return { amount: minutes, unit: 'minutes', direction }
}

/** The offset in minutes of an amount of days, hours or minutes before or after the date. */
export function campaignOffsetMinutes(parts: { amount: number, unit: 'days' | 'hours' | 'minutes', direction: 'before' | 'after' }): number {
  const size = parts.unit === 'days' ? 1440 : parts.unit === 'hours' ? 60 : 1
  const minutes = Math.round(Math.abs(parts.amount) * size)
  return parts.direction === 'before' ? -minutes : minutes
}

// --- Owners ----------------------------------------------------------------------------------------------------------

/** The owner type's grants with `{id}` in their text values replaced by the owner's id. */
export function campaignOwnerGrants(audience: Pick<CampaignOwnerAudience, 'grants'>, ownerId: string): Array<{ kind: string } & Record<string, unknown>> {
  return audience.grants.map(grant => Object.fromEntries(Object.entries(grant)
    .map(([key, value]) => [key, typeof value === 'string' ? value.replaceAll('{id}', ownerId) : value])) as { kind: string } & Record<string, unknown>)
}

// --- Template variables ----------------------------------------------------------------------------------------------

/** `{{event.name}}`: a namespace (the owner type, or `recipient`) and a key, spaces allowed inside the braces. */
const VARIABLE = /\{\{\s*([a-z][a-z0-9-]*)\.([a-z]\w*)\s*\}\}/gi
/** Anything that looks like a variable, so a typo is caught too. */
const ANY_VARIABLE = /\{\{([^{}]*)\}\}/g

/** The variables every managed message can use, besides its owner's. */
export const CAMPAIGN_RECIPIENT_VARIABLES = ['recipient.name'] as const

/** The variable names an owner's messages can use: `<type>.<key>` of its `variables`, and `recipient.name`. */
export function campaignOwnerVariableNames(definition: Pick<CampaignOwnerDefinition, 'type' | 'variables'>): string[] {
  return [...(definition.variables ?? []).map(variable => `${definition.type}.${variable.key}`), ...CAMPAIGN_RECIPIENT_VARIABLES]
}

/** The texts of a campaign's content on its channels (every language). */
function contentTexts(content: CampaignContent, channels: readonly CampaignSendChannel[]): Array<{ path: string[], values: Array<Translated | null | undefined> }> {
  return [
    ...(channels.includes('email') ? [{ path: ['content', 'email'], values: [content.email?.subject, content.email?.body] }] : []),
    ...(channels.includes('sms') ? [{ path: ['content', 'sms'], values: [content.sms?.body] }] : []),
    ...(channels.includes('push') ? [{ path: ['content', 'push'], values: [content.push?.title, content.push?.body, content.push?.url] }] : []),
  ]
}

/** Issues (zod-like) for every `{{…}}` in the content that is not one of `allowed`. */
export function campaignTemplateIssues(content: CampaignContent, channels: readonly CampaignSendChannel[], allowed: readonly string[]): Array<{ path: string[], message: string }> {
  const issues: Array<{ path: string[], message: string }> = []
  for (const { path, values } of contentTexts(content, channels)) {
    const unknown = new Set<string>()
    for (const text of values.flatMap(value => translatedTexts(value))) {
      for (const match of text.matchAll(ANY_VARIABLE)) {
        const name = match[1]!.trim()
        if (!allowed.includes(name)) unknown.add(name)
      }
    }
    for (const name of unknown) issues.push({ path, message: `Unknown variable {{${name}}}. Use one of: ${allowed.map(entry => `{{${entry}}}`).join(', ')}.` })
  }
  return issues
}

/** `text` with each known variable replaced by `replace(name)`; unknown ones (and `undefined` answers) are kept. */
export function renderCampaignTemplate(text: string, replace: (name: string) => string | undefined): string {
  return text.replace(VARIABLE, (match, namespace: string, key: string) => replace(`${namespace}.${key}`) ?? match)
}

/** A variable's value as text: dates in `locale` and `timeZone` (UTC when unset), URLs only when they are http(s). */
export function formatCampaignVariable(
  value: Date | string | number | null | undefined,
  type: 'text' | 'date' | 'url' = 'text',
  options: { locale: string, timeZone?: string } = { locale: 'en' },
): string {
  if (value === null || value === undefined) return ''
  if (type === 'date') {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return ''
    try {
      return new Intl.DateTimeFormat(options.locale, { dateStyle: 'long', timeStyle: 'short', timeZone: options.timeZone ?? 'UTC' }).format(date)
    }
    catch {
      return new Intl.DateTimeFormat('en', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(date)
    }
  }
  const text = value instanceof Date ? value.toISOString() : String(value)
  if (type === 'url') return /^https?:\/\/[^\s<>"'`)\]]+$/i.test(text) ? text : ''
  return text
}
