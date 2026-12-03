import { translate } from '@frigear-nu/ui/translated'
import type { ActivityItemDto } from '../../../types'
import { useModuleT, useTranslatedFallbackLocale, useTranslatedLocale } from '#imports'

// The label key names another module's namespace (`audit.actions.crew.member.approved`). Without a translation, the
// action reads as words: `teams.member.added` is "Member added".
function words(action: string): string {
  const text = action.split('.').slice(1).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * How a line of the feed reads: `label` (the action, from the recording module's locale files, worded for the viewer
 * when it was about them), `actorName` (who did it, or "System"; nothing in a member's own feed, which leaves the
 * actor out), `targetLabel` (what it was done to, in the viewer's language) and `details` (both, and how many times,
 * joined for a second line).
 */
export function useActivityItem() {
  const t = useModuleT('activity')
  const locale = useTranslatedLocale()
  const fallbackLocale = useTranslatedFallbackLocale()
  const namespaces = new Map<string, ReturnType<typeof useModuleT>>()

  const translateKey = (key: string, fallback: string) => {
    const [namespace, ...rest] = key.split('.')
    if (!namespaces.has(namespace!)) namespaces.set(namespace!, useModuleT(namespace!))
    return namespaces.get(namespace!)!(rest.join('.'), fallback)
  }
  // A line about the viewer reads for them ("Approved your crew application"), else as the action.
  const label = (item: ActivityItemDto) => {
    const plain = translateKey(item.labelKey, words(item.action))
    return item.aboutLabelKey ? translateKey(item.aboutLabelKey, plain) : plain
  }
  const actorName = (item: ActivityItemDto) => item.actor === undefined
    ? undefined
    : item.actor?.name ?? (item.actor ? t('deletedUser', 'A former user') : t('system', 'System'))
  const targetLabel = (item: ActivityItemDto) => item.target?.label ? translate(item.target.label, locale.value, fallbackLocale.value) : undefined
  const details = (item: ActivityItemDto) => [
    actorName(item),
    targetLabel(item),
    item.count > 1 ? t('times', '{count} times', { count: item.count }) : undefined,
  ].filter(Boolean).join(' · ')

  return { label, actorName, targetLabel, details }
}
