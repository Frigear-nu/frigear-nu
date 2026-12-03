<script setup lang="ts">
import type { Page } from '@frigear-nu/module-kit/server'
import type { AuditEntryDto } from '../../../types'
import { auditApi } from '../../utils/api'
import { auditActionWords } from '../../utils/kinds'
import { useFormat, useLazyFetch, useLocaleLink, useModuleT, useRuntimeConfig } from '#imports'

defineOptions({ name: 'AuditLogRecentActivity' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// "Recent activity" on the admin dashboard: the latest entries of the audit log, each opening in the viewer
// (`?entry=<id>`), for staff who may read the log (`audit:pii`, the route checks it too).
const RECENT = 11
const t = useModuleT('audit')
const format = useFormat()
const { localize } = useLocaleLink()
const adminPage = useRuntimeConfig().public.auditLog?.pages?.admin
const viewer = adminPage ? localize(adminPage) : undefined
const { data, status } = useLazyFetch<Page<AuditEntryDto>>(auditApi.admin.list, {
  key: 'admin-audit-recent',
  query: { pageSize: RECENT },
})

const kindIcons: Record<string, string> = {
  download: 'i-lucide-download',
  change: 'i-lucide-pencil',
  access: 'i-lucide-eye',
  security: 'i-lucide-shield-alert',
  other: 'i-lucide-activity',
}
// Other modules name their actions in their own locale files (`audit.actions.<action>`). Without one, the action reads
// as words: `teams.member.removed` is "Member removed" (the module shows on the line below).
const actionLabel = (action: string) => t(`actions.${action}`, auditActionWords(action))
const actorName = (entry: AuditEntryDto) => entry.actor?.name
  ?? (entry.actorId ? t('admin.unknownUser', 'Deleted user {id}', { id: entry.actorId }) : t('system', 'System'))
const entryLink = (entry: AuditEntryDto) => viewer ? `${viewer}?entry=${encodeURIComponent(entry.id)}` : undefined
// "Dec 3, 2:02 PM" this year, the full date and time before.
const shortDateTime = (value: string) => new Date(value).getFullYear() === new Date().getFullYear()
  ? format.dateTime(value, { dateStyle: undefined, timeStyle: undefined, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  : format.dateTime(value)
// Static classes, so Tailwind sees them; the tones follow the viewer's kind badges (`AUDIT_KIND_COLORS`).
const kindTones: Record<string, string> = { download: 'text-info', security: 'text-warning' }
const iconColor = (kind: string) => kindTones[kind] ?? 'text-muted'
</script>

<template>
  <ListCard
    :title="framed ? undefined : t('admin.recent.title', 'Recent activity')"
    :description="t('admin.recent.description', 'The latest entries of the audit log.')"
    :loading="(status === 'pending' || status === 'idle') && !data?.items.length"
    :is-empty="(status === 'success' || status === 'error') && !data?.items.length"
    :empty="status === 'error' ? t('admin.recent.error', 'Could not load the audit log.') : t('admin.recent.empty', 'Nothing recorded yet.')"
    :to="viewer"
    :to-label="t('admin.recent.viewAll', 'Open the audit log')"
  >
    <li
      v-for="entry in data?.items"
      :key="entry.id"
      class="flex items-center gap-3"
      data-audit-recent
    >
      <UIcon
        :name="kindIcons[entry.kind] ?? kindIcons.other!"
        :class="['size-4 shrink-0', iconColor(entry.kind)]"
      />
      <div class="min-w-0 flex-1">
        <NuxtLink
          v-if="entryLink(entry)"
          :to="entryLink(entry)"
          class="text-highlighted block truncate font-medium hover:underline"
        >{{ actionLabel(entry.action) }}</NuxtLink>
        <span
          v-else
          class="text-highlighted block truncate font-medium"
        >{{ actionLabel(entry.action) }}</span>
        <p class="text-muted truncate text-xs">
          {{ actorName(entry) }} · {{ entry.module }}
        </p>
      </div>
      <time
        class="text-muted shrink-0 text-xs tabular-nums"
        :datetime="entry.createdAt"
      >{{ shortDateTime(entry.createdAt) }}</time>
    </li>
  </ListCard>
</template>
