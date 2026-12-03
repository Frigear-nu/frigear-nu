<script setup lang="ts">
import { translate } from '@frigear-nu/ui/translated'
import type { ActivityItemDto } from '../../../types'
import { useFormat, useModuleT, useTranslatedFallbackLocale, useTranslatedLocale } from '#imports'

defineOptions({ name: 'ActivityLines' })

// The lines of a feed, as `<li>`s for a list card: the action's label (from the recording module's own locale files,
// `audit.actions.<action>`), who did it, what it was done to and when. A group of repeats says how many.
defineProps<{ items: ActivityItemDto[] }>()

const t = useModuleT('activity')
const format = useFormat()
const locale = useTranslatedLocale()
const fallbackLocale = useTranslatedFallbackLocale()

// The label key names another module's namespace (`audit.actions.crew.member.approved`). Without a translation, the
// action reads as words: `teams.member.added` is "Member added".
const words = (action: string) => {
  const text = action.split('.').slice(1).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}
const label = (item: ActivityItemDto) => {
  const [namespace, ...rest] = item.labelKey.split('.')
  return useModuleT(namespace!)(rest.join('.'), words(item.action))
}
const actorName = (item: ActivityItemDto) => item.actor?.name ?? (item.actor ? t('deletedUser', 'A former user') : t('system', 'System'))
const details = (item: ActivityItemDto) => [
  actorName(item),
  item.target?.label ? translate(item.target.label, locale.value, fallbackLocale.value) : undefined,
  item.count > 1 ? t('times', '{count} times', { count: item.count }) : undefined,
].filter(Boolean).join(' · ')
const when = (value: string) => format.dateTime(value, { dateStyle: 'short', timeStyle: 'short' })
</script>

<template>
  <li
    v-for="item in items"
    :key="item.id"
    class="flex items-center gap-3"
    data-activity-item
  >
    <UIcon
      :name="item.icon"
      class="text-muted size-4 shrink-0"
    />
    <div class="min-w-0 flex-1">
      <p class="text-highlighted truncate font-medium">
        {{ label(item) }}
      </p>
      <p class="text-muted truncate text-xs">
        {{ details(item) }}
      </p>
    </div>
    <time
      class="text-muted shrink-0 text-xs tabular-nums"
      :datetime="item.createdAt"
    >{{ when(item.createdAt) }}</time>
  </li>
</template>
