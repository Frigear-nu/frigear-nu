import type { CampaignDto, CampaignOwnerDefinition, CampaignTrigger, PublicModuleOptions } from '../../../types'
import { campaignOffsetParts } from '../../utils/owners'
import { useCampaignsTranslate } from './useCampaignsTranslate'
import { useModuleT, useRuntimeConfig } from '#imports'

/**
 * The owners of managed campaigns other modules declared (`campaigns:owners`), and how to put a message's trigger and
 * audience into words for staff.
 */
export function useCampaignOwners() {
  const t = useModuleT('campaigns')
  const tr = useCampaignsTranslate()
  const owners = (useRuntimeConfig().public.campaigns as PublicModuleOptions | undefined)?.owners ?? []

  const definition = (type: string | null | undefined): CampaignOwnerDefinition | undefined =>
    type ? owners.find(owner => owner.type === type) : undefined

  /** "1 day before Starts", "When Ticket paid", "Sent by hand". */
  function triggerLabel(trigger: CampaignTrigger | null | undefined, type: string | null | undefined): string {
    const owner = definition(type)
    if (!trigger || trigger.type === 'manual') return t('owner.trigger.manual', 'Sent by hand')
    if (trigger.type === 'event') {
      const happening = owner?.triggers?.find(entry => entry.key === trigger.key)
      return t('owner.trigger.event', 'When {trigger}', { trigger: happening ? tr(happening.label) : trigger.key })
    }
    const anchor = owner?.anchors?.find(entry => entry.key === trigger.anchor)
    const anchorLabel = anchor ? tr(anchor.label) : trigger.anchor
    if (!trigger.offsetMinutes) return t('owner.trigger.at', 'At {anchor}', { anchor: anchorLabel })
    const parts = campaignOffsetParts(trigger.offsetMinutes)
    const unit = parts.amount === 1 ? parts.unit.slice(0, -1) : parts.unit
    const amount = t(`owner.units.${unit}`, { day: '{count} day', days: '{count} days', hour: '{count} hour', hours: '{count} hours', minute: '{count} minute', minutes: '{count} minutes' }[unit] ?? '{count}', { count: parts.amount })
    return parts.direction === 'before'
      ? t('owner.trigger.before', '{amount} before {anchor}', { amount, anchor: anchorLabel })
      : t('owner.trigger.after', '{amount} after {anchor}', { amount, anchor: anchorLabel })
  }

  /** The name of a managed message's audience ("Ticket holders"). */
  function audienceLabel(campaign: Pick<CampaignDto, 'audience' | 'owner'>): string {
    const key = campaign.audience.ownerAudience
    const audience = definition(campaign.owner?.type)?.audiences.find(entry => entry.key === key)
    return audience ? tr(audience.label) : key ?? ''
  }

  return { owners, definition, triggerLabel, audienceLabel }
}
