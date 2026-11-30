<script setup lang="ts">
import type { FrigearIdMatch } from '#shared/types/frigear-id'

// The people a typed email or name may be (`useFrigearIdSearch`): photo, name, Frigear ID number and masked email, one
// tap each. Picking one verifies it by its number, the way a scanned QR code picks a person.
defineProps<{ matches: FrigearIdMatch[], disabled?: boolean }>()
const emit = defineEmits<{ pick: [match: FrigearIdMatch], close: [] }>()

const { t } = useI18n()
const host = useMobileHost()
</script>

<template>
  <section
    class="flex flex-col gap-2"
    data-frigear-id-matches
  >
    <div class="flex items-center justify-between gap-2">
      <p class="text-sm font-medium text-highlighted">
        {{ t('app.wallet.scan.search.pick') }}
      </p>
      <TooltipButton
        :label="t('app.wallet.scan.search.close')"
        :tooltip="t('app.wallet.scan.search.closeTooltip')"
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        size="sm"
        @click="emit('close')"
      />
    </div>
    <ul class="divide-y divide-default overflow-hidden rounded-lg border border-default">
      <li
        v-for="match in matches"
        :key="match.id"
      >
        <button
          type="button"
          class="flex w-full items-center gap-3 p-3 text-left active:bg-elevated disabled:opacity-50"
          :disabled="disabled"
          data-frigear-id-match
          @click="emit('pick', match)"
        >
          <UAvatar
            :src="match.avatar ? host.url(match.avatar) : undefined"
            :alt="match.name ?? undefined"
            icon="i-lucide-user"
            size="lg"
          />
          <span class="min-w-0 flex-1">
            <span class="block truncate font-medium text-highlighted">{{ match.name ?? t('app.wallet.scan.id.noName') }}</span>
            <span class="block truncate text-sm text-muted tabular-nums">
              {{ t('app.wallet.id.number', { id: match.id }) }}<template v-if="match.email"> · {{ match.email }}</template>
            </span>
          </span>
          <UIcon
            name="i-lucide-chevron-right"
            class="size-5 shrink-0 text-dimmed"
          />
        </button>
      </li>
    </ul>
  </section>
</template>
