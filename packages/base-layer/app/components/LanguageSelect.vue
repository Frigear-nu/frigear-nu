<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

const { locale, locales } = useI18n()
const multiLocale = useRuntimeConfig().public.multiLocale === true
const route = useRoute()
const { localizePath } = useContentLocale()

// `@frigear-nu/users`, when installed, saves a signed-in user's choice, so the page is not switched back to the language
// saved before. Nothing listens without it.
const { hooks } = useNuxtApp()
const announceChoice = (code: string) =>
  (hooks as unknown as { callHook: (name: 'users:locale:choose', locale: string) => Promise<void> | void }).callHook('users:locale:choose', code)

const languageToCountry: Record<string, string> = {
  ar: 'sa', bn: 'bd', ca: 'es', ckb: 'iq', cs: 'cz', da: 'dk',
  el: 'gr', en: 'gb', et: 'ee', he: 'il', hi: 'in', hy: 'am',
  ja: 'jp', kk: 'kz', km: 'kh', ko: 'kr', ky: 'kg', lb: 'lu',
  ms: 'my', nb: 'no', sl: 'si', sv: 'se', uk: 'ua', ur: 'pk', vi: 'vn',
}

function getEmojiFlag(loc: string): string {
  const baseLanguage = loc.split('-')[0]?.toLowerCase() || loc
  const countryCode = languageToCountry[baseLanguage] || loc.replace(/^.*-/, '').slice(0, 2)

  return countryCode.toUpperCase()
    .split('')
    .map(char => String.fromCodePoint(0x1F1A5 + char.charCodeAt(0)))
    .join('')
}

const items = computed<DropdownMenuItem[]>(() =>
  (locales.value || []).map(l => ({
    label: l.name,
    onClick: async () => {
      await announceChoice(l.code)
      // The same page, so it replaces this one in the history: going back would redirect here again.
      return navigateTo({ path: localizePath(route.path, l.code), query: route.query, hash: route.hash }, { replace: true })
    },
    active: l.code === locale.value,
    // stash the code so the trailing slot can look up the flag
    value: l.code,
  })),
)

const currentLabel = computed(() =>
  (locales.value || []).find(l => l.code === locale.value)?.name ?? locale.value,
)
</script>

<template>
  <UDropdownMenu
    v-if="multiLocale"
    :items="items"
    :content="{ align: 'end' }"
    :ui="{ content: 'w-44' }"
  >
    <UButton
      color="neutral"
      variant="ghost"
      class="size-8"
      :aria-label="`Change language, current: ${currentLabel}`"
    >
      <template #trailing>
        <span class="text-lg">{{ getEmojiFlag(locale) }}</span>
      </template>
    </UButton>

    <template #item-trailing="{ item }">
      <span class="size-5 text-center text-base">
        {{ getEmojiFlag((item as any).value) }}
      </span>
    </template>
  </UDropdownMenu>
</template>
