<script setup lang="ts">
import type { AdminAttentionDto, AdminAttentionItemDto, AdminAttentionSeverity } from '../../../types'
import { adminApi } from '../../utils/api'
import { computed, surfaceClass, useLazyFetch, useLocaleLink, useModuleT } from '#imports'

defineOptions({ name: 'AdminAttention' })
// `framed`: on the admin dashboard of `@frigear-nu/dashboard`, whose frame shows the title, so the card shows none.
defineProps<{ framed?: boolean }>()

// "Needs attention": every module's checks (`extendAdminAttention`) in one card. What waits comes first, most urgent
// first, each row a link to where it is dealt with; the checks at zero follow as quiet rows, and when every check is at
// zero the card says "All clear" above them.
const t = useModuleT('admin')
const { localize } = useLocaleLink()
const { data, status, refresh } = useLazyFetch<AdminAttentionDto>(adminApi.attention, { key: 'admin-attention' })

const RANK: Record<AdminAttentionSeverity, number> = { error: 0, warning: 1, info: 2 }
const ICONS: Record<AdminAttentionSeverity, string> = { error: 'i-lucide-circle-alert', warning: 'i-lucide-triangle-alert', info: 'i-lucide-info' }
const TINTS: Record<AdminAttentionSeverity, string> = {
  error: 'bg-error/10 text-error',
  warning: 'bg-warning/10 text-warning',
  info: 'bg-info/10 text-info',
}

const items = computed(() => data.value?.items ?? [])
const waiting = computed(() => items.value
  .filter(item => item.count > 0 || item.error)
  .sort((a, b) => Number(!!a.error) - Number(!!b.error) || RANK[a.severity] - RANK[b.severity] || b.count - a.count))
const clear = computed(() => items.value.filter(item => item.count === 0 && !item.error))
// The clear checks as quiet rows below what waits; past three, the rest fold into one line with a tooltip. When nothing
// waits, every check shows: the card then lists what was checked under its "All clear" line.
const CLEAR_ROWS = 3
const clearShown = computed(() => waiting.value.length && clear.value.length > CLEAR_ROWS + 1 ? clear.value.slice(0, CLEAR_ROWS) : clear.value)
const clearHidden = computed(() => clear.value.slice(clearShown.value.length))
const loading = computed(() => (status.value === 'pending' || status.value === 'idle') && !data.value)

// The label keys are the contributing modules' own (`crew.admin.attention.applications`): their first segment is the
// namespace. One translator per namespace, built on first use (during render, where `useNuxtApp` works).
const translators = new Map<string, ReturnType<typeof useModuleT>>()
const labelOf = (item: AdminAttentionItemDto) => {
  const key = item.labelKey
  const dot = key?.indexOf('.') ?? -1
  if (!key || dot < 1) return item.label
  const namespace = key.slice(0, dot)
  if (!translators.has(namespace)) translators.set(namespace, useModuleT(namespace))
  return translators.get(namespace)!(key.slice(dot + 1), item.label)
}
const linkOf = (item: AdminAttentionItemDto) => item.to && !/^https?:\/\//.test(item.to) ? localize(item.to) : item.to
</script>

<template>
  <section :class="[surfaceClass, 'flex h-full flex-col']">
    <div
      v-if="!framed"
      class="border-default border-b px-4 py-3"
    >
      <h2 class="text-highlighted text-sm font-semibold">
        {{ t('attention.title', 'Needs attention') }}
      </h2>
    </div>

    <div
      v-if="loading"
      class="space-y-3 p-4"
    >
      <USkeleton class="h-8 w-full" />
      <USkeleton class="h-8 w-5/6" />
      <USkeleton class="h-8 w-2/3" />
    </div>

    <div
      v-else-if="status === 'error'"
      class="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
    >
      <p class="text-muted text-sm">
        {{ t('attention.error', 'Could not load what needs attention.') }}
      </p>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-refresh-cw"
        :label="t('attention.retry', 'Try again')"
        @click="refresh()"
      />
    </div>

    <div
      v-else-if="!waiting.length && !clear.length"
      class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
      data-admin-attention-clear
    >
      <span class="bg-success/10 text-success flex size-11 items-center justify-center rounded-full">
        <UIcon
          name="i-lucide-check-check"
          class="size-6"
        />
      </span>
      <div class="space-y-1">
        <p class="text-highlighted text-sm font-semibold">
          {{ t('attention.clearTitle', 'All clear') }}
        </p>
        <p class="text-muted text-sm">
          {{ t('attention.nothingToWatch', 'None of the checks here apply to you.') }}
        </p>
      </div>
    </div>

    <template v-else>
      <div
        v-if="!waiting.length"
        class="flex items-center gap-3 px-4 py-3"
        data-admin-attention-clear
      >
        <span class="bg-success/10 text-success flex size-8 shrink-0 items-center justify-center rounded-full">
          <UIcon
            name="i-lucide-check-check"
            class="size-4"
          />
        </span>
        <div class="min-w-0">
          <p class="text-highlighted text-sm font-semibold">
            {{ t('attention.clearTitle', 'All clear') }}
          </p>
          <p class="text-muted text-sm text-pretty">
            {{ t('attention.clearDescription', 'Nothing is waiting for an administrator right now.') }}
          </p>
        </div>
      </div>
      <ul
        v-else
        class="divide-default divide-y px-2 py-1"
      >
        <li
          v-for="item in waiting"
          :key="item.id"
          :data-admin-attention="item.id"
        >
          <ULink
            :to="linkOf(item)"
            class="hover:bg-elevated focus-visible:outline-primary flex items-center gap-3 rounded-md px-2 py-2.5 transition-colors focus-visible:outline-2"
          >
            <span :class="['flex size-8 shrink-0 items-center justify-center rounded-full', item.error ? 'bg-elevated text-muted' : TINTS[item.severity]]">
              <UIcon
                :name="item.icon ?? ICONS[item.severity]"
                class="size-4"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="text-highlighted block text-sm font-medium text-pretty">{{ labelOf(item) }}</span>
              <span
                v-if="item.error"
                class="text-muted block text-xs"
              >{{ t('attention.checkFailed', 'Could not check this right now.') }}</span>
            </span>
            <UBadge
              v-if="!item.error"
              :color="item.severity"
              variant="subtle"
              class="tabular-nums"
              :label="String(item.count)"
            />
            <UIcon
              v-if="item.to"
              name="i-lucide-chevron-right"
              class="text-dimmed size-4 shrink-0"
            />
          </ULink>
        </li>
      </ul>
      <ul
        v-if="clear.length"
        class="border-default flex flex-col gap-0.5 border-t px-2 py-2"
        :aria-label="t('attention.clearList', 'Checks that are clear')"
      >
        <li
          v-for="item in clearShown"
          :key="item.id"
          class="text-muted flex items-center gap-3 px-2 py-1 text-sm"
          :data-admin-attention-clear-item="item.id"
        >
          <span class="flex size-8 shrink-0 items-center justify-center">
            <UIcon
              name="i-lucide-circle-check"
              class="text-success size-4"
            />
          </span>
          <span class="min-w-0 flex-1 text-pretty">{{ labelOf(item) }}</span>
          <span class="text-dimmed shrink-0 text-xs">{{ t('attention.clearItem', 'Clear') }}</span>
        </li>
        <li
          v-if="clearHidden.length"
          class="px-2 py-1"
        >
          <UTooltip :text="clearHidden.map(labelOf).join(', ')">
            <span class="text-muted inline-flex items-center gap-3 text-sm">
              <span class="flex size-8 shrink-0 items-center justify-center">
                <UIcon
                  name="i-lucide-circle-check"
                  class="text-success size-4"
                />
              </span>
              {{ t('attention.moreClear', '{count} more checks are clear', { count: clearHidden.length }) }}
            </span>
          </UTooltip>
        </li>
      </ul>
    </template>
  </section>
</template>
