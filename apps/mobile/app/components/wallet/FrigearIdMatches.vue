<script setup lang="ts">
import type { FrigearIdMatch } from '#shared/types/frigear-id'

// The people a typed email or name may be (`useFrigearIdSearch`): photo, name, Frigear ID number and masked email, one
// big row each. Picking one verifies it by its number, the way a scanned QR code picks a person.
defineProps<{ matches: FrigearIdMatch[], disabled?: boolean }>()
const emit = defineEmits<{ pick: [match: FrigearIdMatch] }>()

const { t } = useI18n()
const host = useMobileHost()
</script>

<template>
  <section
    class="flex flex-col gap-3"
    data-frigear-id-matches
  >
    <p class="text-xl font-bold text-highlighted">
      {{ t('app.wallet.scan.search.pick') }}
    </p>
    <ul class="divide-y divide-default overflow-hidden rounded-xl border-2 border-default">
      <li
        v-for="match in matches"
        :key="match.id"
      >
        <button
          type="button"
          class="flex min-h-20 w-full items-center gap-4 p-4 text-left active:bg-elevated disabled:opacity-50"
          :disabled="disabled"
          data-frigear-id-match
          @click="emit('pick', match)"
        >
          <UAvatar
            :src="match.avatar ? host.url(match.avatar) : undefined"
            :alt="match.name ?? undefined"
            icon="i-lucide-user"
            size="2xl"
          />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-xl font-bold text-highlighted">{{ match.name ?? t('app.wallet.scan.id.noName') }}</span>
            <span class="block truncate text-lg text-toned tabular-nums">
              {{ t('app.wallet.id.number', { id: match.id }) }}<template v-if="match.email"> · {{ match.email }}</template>
            </span>
          </span>
          <UIcon
            name="i-lucide-chevron-right"
            class="size-8 shrink-0 text-highlighted"
          />
        </button>
      </li>
    </ul>
  </section>
</template>
