<script setup lang="ts">
import { inboxApi } from '../../utils/api'
import type { InboxSummaryDto } from '../../../types'
import { computed, iconTintClass, resolveComponent, useCachedFetch, useDashboardItem, useInboxLinks, useModuleT } from '#imports'

defineOptions({ name: 'InboxDashboardSummary' })

// "Inbox" (`inbox.summary`): the open or pending threads nobody has and those assigned to the person, side by side, in
// the mailboxes they read, each a link to the filtered thread list. It renders nothing while loading and for people
// who read no mailbox, so volunteers never see an inbox card. Only ever a dashboard item: the item's frame shows the
// title, so the card has no heading of its own.
const NuxtLink = resolveComponent('NuxtLink')
const t = useModuleT('inbox.dashboard')
const links = useInboxLinks()
const { data, status } = useCachedFetch<InboxSummaryDto>(inboxApi.admin.summary, {
  key: 'inbox:summary',
  ttl: 0,
  lazy: true,
  onResponseError: () => {},
})
const visible = computed(() => status.value === 'success' && (data.value?.mailboxes ?? 0) > 0)
// The item (`optional`) stays out of the grid until the counts are in, and for good when there is no mailbox. Bound, so
// the server already sends the card when it shows (an older `@frigear-nu/dashboard` checks what the card renders).
useDashboardItem().bind?.({
  loading: () => status.value === 'idle' || status.value === 'pending',
  empty: () => !visible.value && status.value !== 'idle' && status.value !== 'pending',
})

// The counts link to the staff thread list only for those who can open it (`canOpenAdmin`); for the rest they are
// plain figures.
const canOpen = computed(() => data.value?.canOpenAdmin !== false)
const counts = computed(() => [
  {
    key: 'unassigned',
    icon: 'i-lucide-inbox',
    color: (data.value?.unassigned ?? 0) > 0 ? 'warning' as const : 'neutral' as const,
    value: data.value?.unassigned ?? 0,
    label: t('unassigned', 'Unassigned'),
    hint: t('unassignedHint', 'Open threads nobody has picked up'),
    to: canOpen.value ? links.admin({ assignee: 'none' }) : '',
  },
  {
    key: 'mine',
    icon: 'i-lucide-user-check',
    color: (data.value?.mine ?? 0) > 0 ? 'primary' as const : 'neutral' as const,
    value: data.value?.mine ?? 0,
    label: t('mine', 'Assigned to you'),
    hint: t('mineHint', 'Open threads waiting for your answer'),
    to: canOpen.value ? links.admin({ assignee: 'me' }) : '',
  },
])
</script>

<template>
  <div
    v-if="visible"
    class="divide-default grid h-full grid-cols-2 divide-x"
    data-inbox-summary
  >
    <component
      :is="count.to ? NuxtLink : 'div'"
      v-for="count in counts"
      :key="count.key"
      :to="count.to || undefined"
      :class="['group flex min-w-0 items-start gap-3 p-4', count.to && 'hover:bg-elevated focus-visible:outline-primary transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2']"
      :data-inbox-summary-count="count.key"
    >
      <span
        :class="[iconTintClass(count.color), 'flex shrink-0 items-center justify-center rounded-full p-2 ring ring-inset']"
        aria-hidden="true"
      >
        <UIcon
          :name="count.icon"
          class="size-4"
        />
      </span>
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="text-muted truncate text-xs">{{ count.label }}</span>
        <span class="text-highlighted text-2xl leading-tight font-semibold tabular-nums">{{ count.value }}</span>
        <span class="text-muted text-xs">{{ count.hint }}</span>
      </span>
    </component>
  </div>
</template>
