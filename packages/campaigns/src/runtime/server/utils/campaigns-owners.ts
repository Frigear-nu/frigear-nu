import type { H3Event } from 'h3'
import { db, schema } from '@nuxthub/db'
import { and, desc, eq, inArray } from 'drizzle-orm'
import type { z } from 'zod'
import { apiError, chunkParams, isoDate, notFound, validationError } from '@frigear-nu/module-kit/server'
import { newId } from '@frigear-nu/module-kit/id'
import type {
  CampaignDto,
  CampaignOwnerCampaignsDto,
  CampaignOwnerDefinition,
  CampaignOwnerRefDto,
  CampaignOwnerResolveContext,
  CampaignOwnerResolved,
  CampaignTrigger,
  PublicModuleOptions,
} from '../../../types'
import { campaignSendIssues } from '../../utils/delivery'
import { campaignOwnerGrants, campaignOwnerVariableNames, campaignRelativeState, campaignTemplateIssues } from '../../utils/owners'
import type { campaignOwnerCreateInput, campaignOwnerPatchInput } from '../../utils/schemas'
import { campaignDeliveryCountsMany, campaignsRequireDraft, findCampaign, getCampaignOr404, toCampaignDto } from './campaigns-campaigns'
import type { CampaignRow } from './campaigns-campaigns'
import { campaignsCancel, campaignsCreateLinks } from './campaigns-deliver'

// Managed campaigns: a campaign another module's record owns (an event, an operation, a team). The owner module declares
// its type at build time (`campaigns:owners`), answers `campaigns:owner:resolve` at run time, and calls
// `campaignsOwnerChanged`, `campaignsOwnerRemoved` and `campaignsTrigger` from its own hooks. Its messages are edited
// through the owner (its permission, its audiences, its dates and happenings), never in the general campaigns admin.

type Permission = Parameters<typeof authorize>[1]

/** The owner types modules declared (`campaigns:owners`). */
export function campaignsOwnerDefinitions(): CampaignOwnerDefinition[] {
  return (useRuntimeConfig().public.campaigns as PublicModuleOptions | undefined)?.owners ?? []
}

export function campaignsOwnerDefinition(type: string | null | undefined): CampaignOwnerDefinition | undefined {
  return type ? campaignsOwnerDefinitions().find(definition => definition.type === type) : undefined
}

/** The owner as its module answers `campaigns:owner:resolve`; `null` when nobody knows it (deleted, or a type not installed). */
export async function campaignsResolveOwner(type: string, id: string): Promise<CampaignOwnerResolved | null> {
  const ctx: CampaignOwnerResolveContext = { type, id, owner: null }
  try {
    await useNitroApp().hooks.callHook('campaigns:owner:resolve', ctx)
  }
  catch (error) {
    console.error(`[campaigns] the ${type} owner ${id} could not be resolved`, error)
    return null
  }
  return ctx.owner
}

/** The owner of each managed row, resolved once per owner, for the DTOs. */
export async function campaignsOwnerRefs(rows: readonly CampaignRow[]): Promise<Map<string, CampaignOwnerRefDto>> {
  const refs = new Map<string, CampaignOwnerRefDto>()
  for (const row of rows) {
    if (!row.ownerType || !row.ownerId) continue
    const key = `${row.ownerType}:${row.ownerId}`
    if (refs.has(key)) continue
    const owner = await campaignsResolveOwner(row.ownerType, row.ownerId)
    refs.set(key, { type: row.ownerType, id: row.ownerId, name: owner?.name ?? null, url: owner?.url ?? null })
  }
  return refs
}

/** Campaign DTOs with their owners resolved. */
export async function campaignsToDtos(rows: readonly CampaignRow[]): Promise<CampaignDto[]> {
  const refs = await campaignsOwnerRefs(rows)
  return rows.map(row => toCampaignDto(row, row.ownerType ? refs.get(`${row.ownerType}:${row.ownerId}`) : null))
}

export async function campaignsToDto(row: CampaignRow): Promise<CampaignDto> {
  return (await campaignsToDtos([row]))[0]!
}

// --- Access ------------------------------------------------------------------------------------------------------------

/**
 * Access to an owner's messages: its permission (`events:manage`) before anything is loaded, then with the owner record,
 * so its policies apply. An unknown type is 404 `not_found` once the caller is signed in; an owner nobody knows is 404.
 */
export async function campaignsAuthorizeOwner(event: H3Event, type: string, id: string) {
  const definition = campaignsOwnerDefinition(type)
  if (!definition) {
    await requireAuth(event)
    throw notFound('Nothing here manages messages.')
  }
  const permission = definition.permission as Permission
  const principal = await authorize(event, permission)
  const owner = await campaignsResolveOwner(type, id)
  if (!owner) throw notFound('This record does not exist.')
  await authorize(event, permission, owner.record ?? { id })
  return { definition, owner, principal }
}

/**
 * Access to one campaign for a campaigns route: `permission` (`campaigns:manage`, `campaigns:send`), or, for a managed
 * campaign, its owner's permission with the owner record, so the owner's managers reach their own messages only. A caller
 * with neither gets the 401/403 of `permission`, before any 404.
 */
export async function campaignsAuthorizeCampaign(event: H3Event, id: string, permission: Permission) {
  if (await allows(event, permission)) {
    const principal = await authorize(event, permission)
    const row = await getCampaignOr404(id)
    await authorize(event, permission, row)
    return { row, principal, viaOwner: false }
  }
  await requireAuth(event)
  const row = await findCampaign(id)
  const definition = campaignsOwnerDefinition(row?.ownerType)
  if (!row || !definition || !row.ownerId) return refuse(event, permission)
  const ownerPermission = definition.permission as Permission
  if (!await allows(event, ownerPermission)) return refuse(event, permission)
  const owner = await campaignsResolveOwner(definition.type, row.ownerId)
  const principal = await authorize(event, ownerPermission, owner?.record ?? { id: row.ownerId })
  return { row, principal, viaOwner: true }
}

/** Throws what `authorize` answers for `permission` (the caller does not hold it). */
async function refuse(event: H3Event, permission: Permission): Promise<never> {
  await authorize(event, permission)
  throw apiError(403, 'forbidden', 'You are not allowed to do this.')
}

/** 409 `campaign_managed`: a managed campaign is edited through its owner only. */
export function campaignsRequireUnmanaged(row: CampaignRow): void {
  if (row.ownerType) {
    throw apiError(409, 'campaign_managed', 'This message is managed by its owner: change it there.', { owner: { type: row.ownerType, id: row.ownerId } })
  }
}

// --- The owner's messages ------------------------------------------------------------------------------------------------

/** `GET /api/admin/campaigns/owners/:type/:id/campaigns`: the owner and its campaigns, newest first, with live counts. */
export async function campaignsOwnerCampaigns(definition: CampaignOwnerDefinition, id: string, owner: CampaignOwnerResolved): Promise<CampaignOwnerCampaignsDto> {
  const c = schema.campaigns
  const rows = await db.select().from(c).where(and(eq(c.ownerType, definition.type), eq(c.ownerId, id))).orderBy(desc(c.createdAt), desc(c.id)).limit(500)
  const live = await campaignDeliveryCountsMany(rows.filter(row => row.startedAt).map(row => row.id))
  const ref: CampaignOwnerRefDto = { type: definition.type, id, name: owner.name, url: owner.url ?? null }
  const anchors = Object.fromEntries((definition.anchors ?? []).map(anchor => [anchor.key, isoDate(toDate(owner.anchors?.[anchor.key]))]))
  return {
    owner: { ...ref, live: owner.live !== false, anchors },
    campaigns: rows.map(row => ({ ...toCampaignDto(row, ref), counts: live.get(row.id) ?? row.counts ?? null })),
  }
}

const toDate = (value: Date | string | null | undefined): Date | null => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** The owner's audience by key: 400 `validation_failed` for one it does not offer. */
function ownerAudience(definition: CampaignOwnerDefinition, key: string) {
  const audience = definition.audiences.find(entry => entry.key === key)
  if (!audience) throw validationError([{ path: ['audience'], message: `Pick one of: ${definition.audiences.map(entry => entry.key).join(', ')}.` }])
  return audience
}

/** 400 `validation_failed` for a trigger the owner does not offer (a date or happening it does not have). */
function checkTrigger(definition: CampaignOwnerDefinition, trigger: CampaignTrigger): void {
  if (trigger.type === 'relative' && !(definition.anchors ?? []).some(anchor => anchor.key === trigger.anchor)) {
    throw validationError([{ path: ['trigger', 'anchor'], message: `Pick one of the dates: ${(definition.anchors ?? []).map(anchor => anchor.key).join(', ') || 'none'}.` }])
  }
  if (trigger.type === 'event' && !(definition.triggers ?? []).some(entry => entry.key === trigger.key)) {
    throw validationError([{ path: ['trigger', 'key'], message: `Pick one of: ${(definition.triggers ?? []).map(entry => entry.key).join(', ') || 'none'}.` }])
  }
}

/** 400 `validation_failed` for an unknown `{{variable}}` in the texts of the channels. */
function checkTemplate(definition: CampaignOwnerDefinition, row: Pick<CampaignRow, 'content' | 'channels'>): void {
  const issues = campaignTemplateIssues(row.content, row.channels, campaignOwnerVariableNames(definition))
  if (issues.length) throw validationError(issues)
}

export async function campaignsCreateOwnerCampaign(
  event: H3Event,
  definition: CampaignOwnerDefinition,
  ownerId: string,
  input: z.output<typeof campaignOwnerCreateInput>,
  createdBy: number | null,
): Promise<CampaignRow> {
  const audience = ownerAudience(definition, input.audience)
  checkTrigger(definition, input.trigger)
  checkTemplate(definition, input)
  const grants = await grantsValidate(event, campaignOwnerGrants(audience, ownerId) as Parameters<typeof grantsValidate>[1], { field: 'audience' })
  const id = newId('cmp')
  await db.insert(schema.campaigns).values({
    id,
    kind: 'people',
    name: input.name,
    channels: input.channels,
    audience: { grants, ownerAudience: audience.key },
    content: input.content,
    locale: input.locale ?? null,
    trackClicks: input.trackClicks,
    trackOpens: input.trackOpens,
    important: input.important,
    status: 'draft',
    ownerType: definition.type,
    ownerId,
    topic: definition.topic.key,
    trigger: input.trigger,
    createdBy,
  })
  return getCampaignOr404(id)
}

export async function campaignsUpdateOwnerCampaign(
  event: H3Event,
  definition: CampaignOwnerDefinition,
  row: CampaignRow,
  patch: z.output<typeof campaignOwnerPatchInput>,
): Promise<CampaignRow> {
  campaignsRequireDraft(row)
  const changes: Partial<typeof schema.campaigns.$inferInsert> = {}
  for (const key of ['name', 'channels', 'content', 'locale', 'trackClicks', 'trackOpens', 'important'] as const) {
    if (patch[key] !== undefined) (changes as Record<string, unknown>)[key] = patch[key]
  }
  if (patch.trigger) {
    checkTrigger(definition, patch.trigger)
    changes.trigger = patch.trigger
  }
  if (patch.audience) {
    const audience = ownerAudience(definition, patch.audience)
    const grants = await grantsValidate(event, campaignOwnerGrants(audience, row.ownerId!) as Parameters<typeof grantsValidate>[1], { field: 'audience' })
    changes.audience = { grants, ownerAudience: audience.key }
  }
  checkTemplate(definition, { content: changes.content ?? row.content, channels: changes.channels ?? row.channels })
  if (!Object.keys(changes).length) return row
  const c = schema.campaigns
  await db.update(c).set({ ...changes, updatedAt: new Date() }).where(and(eq(c.id, row.id), eq(c.status, 'draft')))
  const updated = await getCampaignOr404(row.id)
  campaignsRequireDraft(updated)
  return updated
}

/** The owner-scoped routes act on the owner's own campaigns only: 404 for another's. */
export async function campaignsOwnerCampaignOr404(type: string, ownerId: string, campaignId: string): Promise<CampaignRow> {
  const row = await findCampaign(campaignId)
  if (!row || row.ownerType !== type || row.ownerId !== ownerId) throw notFound('Campaign not found.')
  return row
}

/** 400 `validation_failed` unless a managed draft can go out: the usual checks and its variables. */
export function campaignsCheckManagedSend(row: CampaignRow): void {
  const definition = campaignsOwnerDefinition(row.ownerType)
  const issues = [
    ...campaignSendIssues(row),
    ...(definition ? campaignTemplateIssues(row.content, row.channels, campaignOwnerVariableNames(definition)) : []),
  ]
  if (issues.length) throw validationError(issues)
}

// --- Arming, pausing -------------------------------------------------------------------------------------------------------

/**
 * Arms a managed draft by its trigger: a `relative` one is `scheduled` at its owner's date plus the offset (or `held` when
 * that is passed, or the owner is not live), an `event` one is `active`. A `manual` one is sent or scheduled instead
 * (409 `trigger_manual`); 409 `not_draft` for anything but a draft.
 */
export async function campaignsActivate(event: H3Event, row: CampaignRow, sentBy: number | null): Promise<CampaignRow> {
  campaignsRequireDraft(row)
  const trigger = row.trigger
  if (!row.ownerType || !row.ownerId || !trigger || trigger.type === 'manual') {
    throw apiError(409, 'trigger_manual', 'This message is sent by hand: send it now or schedule it.')
  }
  campaignsCheckManagedSend(row)
  const definition = campaignsOwnerDefinition(row.ownerType)
  if (definition) {
    await grantsValidate(event, (row.audience.grants ?? []) as Parameters<typeof grantsValidate>[1], { field: 'audience' })
  }
  const owner = await campaignsResolveOwner(row.ownerType, row.ownerId)
  if (!owner) throw notFound('The record that manages this message does not exist any more.')
  const now = new Date()
  const origin = authSiteOrigin(event)
  const c = schema.campaigns
  const common = { sentBy, origin, recipientUserIds: null, materializeCursor: null, materializedAt: null, updatedAt: now }
  if (trigger.type === 'relative') {
    const state = campaignRelativeState(trigger, owner.anchors?.[trigger.anchor], { now, live: owner.live })
    await db.update(c).set({ ...common, status: state.status, scheduledAt: state.scheduledAt }).where(and(eq(c.id, row.id), eq(c.status, 'draft')))
  }
  else {
    // Armed: every `campaignsTrigger` adds deliveries to this row; nothing to materialize.
    await db.update(c).set({ ...common, status: 'active', startedAt: now, materializedAt: now }).where(and(eq(c.id, row.id), eq(c.status, 'draft')))
    await campaignsCreateLinks({ ...row, sentBy }, owner)
  }
  const updated = await getCampaignOr404(row.id)
  if (updated.status === 'draft') throw apiError(409, 'not_draft', 'Only a draft campaign can be armed.', { status: updated.status })
  return updated
}

/** Stops an armed campaign reacting to its owner's happenings for now. 409 `not_active` otherwise. */
export async function campaignsPause(row: CampaignRow): Promise<CampaignRow> {
  return setArmed(row, 'active', 'paused', 'not_active', 'Only an armed message can be paused.')
}

/** Arms a paused campaign again. 409 `not_paused` otherwise. */
export async function campaignsResume(row: CampaignRow): Promise<CampaignRow> {
  return setArmed(row, 'paused', 'active', 'not_paused', 'Only a paused message can be resumed.')
}

async function setArmed(row: CampaignRow, from: 'active' | 'paused', to: 'active' | 'paused', code: string, message: string): Promise<CampaignRow> {
  if (row.status !== from) throw apiError(409, code, message, { status: row.status })
  const c = schema.campaigns
  await db.update(c).set({ status: to, updatedAt: new Date() }).where(and(eq(c.id, row.id), eq(c.status, from)))
  const updated = await getCampaignOr404(row.id)
  if (updated.status !== to) throw apiError(409, code, message, { status: updated.status })
  return updated
}

// --- What the owner module calls ------------------------------------------------------------------------------------------

const ownerCondition = (type: string, id: string) => and(eq(schema.campaigns.ownerType, type), eq(schema.campaigns.ownerId, String(id)))

/**
 * The owner changed (its dates, or whether it is live): every relative message of it that has not gone out is timed
 * again, `scheduled` at the new time or `held` when that is passed (unless `ifLate: 'send'`) or the owner is not live.
 * Call it from the owner's update hook. Resolves with how many messages changed.
 */
export async function campaignsOwnerChanged(type: string, id: string, options: { now?: Date } = {}): Promise<number> {
  const c = schema.campaigns
  const rows = (await db.select().from(c).where(and(ownerCondition(type, id), inArray(c.status, ['scheduled', 'held']))))
    .filter(row => row.trigger?.type === 'relative')
  if (!rows.length) return 0
  const owner = await campaignsResolveOwner(type, String(id))
  if (!owner) return 0
  const now = options.now ?? new Date()
  let changed = 0
  for (const row of rows) {
    const trigger = row.trigger as Extract<CampaignTrigger, { type: 'relative' }>
    const state = campaignRelativeState(trigger, owner.anchors?.[trigger.anchor], { now, live: owner.live })
    if (state.status === row.status && state.scheduledAt?.getTime() === row.scheduledAt?.getTime()) continue
    await db.update(c).set({ status: state.status, scheduledAt: state.scheduledAt, updatedAt: now })
      .where(and(eq(c.id, row.id), inArray(c.status, ['scheduled', 'held'])))
    changed++
  }
  return changed
}

/**
 * The owner is gone (deleted, archived): its messages waiting to go out are cancelled and its armed ones paused, so
 * nothing more goes out for it. Messages already sending finish. Resolves with how many messages changed.
 */
export async function campaignsOwnerRemoved(type: string, id: string): Promise<number> {
  const c = schema.campaigns
  const rows = await db.select().from(c).where(and(ownerCondition(type, id), inArray(c.status, ['scheduled', 'held', 'active'])))
  for (const row of rows) {
    if (row.status === 'active') await db.update(c).set({ status: 'paused', updatedAt: new Date() }).where(and(eq(c.id, row.id), eq(c.status, 'active')))
    else await campaignsCancel(row)
  }
  return rows.length
}

/**
 * `key` happened to the owner for `userIds` (a ticket was paid): each armed message of the owner on `key` gets a
 * delivery per channel for each of them, which the deliver task sends within a minute. A person gets each message once,
 * however often it happens. Resolves with how many messages it reached.
 */
export async function campaignsTrigger(type: string, id: string, key: string, input: { userIds: Iterable<string | number> }): Promise<number> {
  const userIds = [...new Set([...input.userIds].map(String))].filter(value => /^\d+$/.test(value)).map(Number)
  if (!userIds.length) return 0
  const c = schema.campaigns
  const rows = (await db.select().from(c).where(and(ownerCondition(type, id), eq(c.status, 'active'))))
    .filter(row => row.trigger?.type === 'event' && row.trigger.key === key)
  for (const row of rows) {
    const deliveries = userIds.flatMap(userId => row.channels.map(channel => ({ id: newId('cmd'), campaignId: row.id, channel, userId })))
    // The unique (campaign, channel, user) key keeps it to one message per person and channel.
    for (const chunk of chunkParams(deliveries, 6)) await db.insert(schema.campaignDeliveries).values(chunk).onConflictDoNothing()
  }
  return rows.length
}
