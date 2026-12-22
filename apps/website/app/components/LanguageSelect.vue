<script setup lang="ts">
const { locale, locales, setLocale } = useI18n()
const switchLocalePath = useSwitchLocalePath()
const multiLocale = useRuntimeConfig().public.multiLocale === true
const availableLocales = computed(() => normalizeLocales(locales.value))

const localeObj = computed(() => availableLocales.value.find(localeItem => localeItem.code === locale.value) || {
  name: locale.value,
  code: locale.value,
})

// Tells the users module about the choice first: without it the Danish page would redirect back to a signed-in user's
// saved language. Replaces the page in the history, since going back to the other language would redirect here again.
// Clicks that open a new tab are left to the browser.
const nuxtApp = useNuxtApp()
const open = ref(false)
let picked: string | undefined
async function choose(event: MouseEvent, code: Parameters<typeof switchLocalePath>[0]) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  open.value = false
  picked = code
  await nuxtApp.callHook('users:locale:choose', code)
  await navigateTo(switchLocalePath(code), { replace: true })
  // Picked back before the switch to another language was done: the page never moved, but its texts did.
  if (picked === code && locale.value !== code) await setLocale(code)
}

function getFlagUrl(locale: string): string {
  const languageToCountry: Record<string, string> = {
    ar: 'sa',
    bn: 'bd',
    ca: 'es',
    ckb: 'iq',
    cs: 'cz',
    da: 'dk',
    el: 'gr',
    en: 'gb',
    et: 'ee',
    he: 'il',
    hi: 'in',
    hy: 'am',
    ja: 'jp',
    kk: 'kz',
    km: 'kh',
    ko: 'kr',
    ky: 'kg',
    lb: 'lu',
    ms: 'my',
    nb: 'no',
    sl: 'si',
    sv: 'se',
    uk: 'ua',
    ur: 'pk',
    vi: 'vn',
    es: 'es',
    id: 'id',
  }

  const baseLanguage = locale.split('-')[0]?.toLowerCase() || locale
  const countryCode = languageToCountry[baseLanguage] || locale.replace(/^.*-/, '').slice(0, 2)

  return `https://flagcdn.com/w20/${countryCode.toLowerCase()}.png`
}
</script>

<template>
  <ClientOnly v-if="multiLocale">
    <UPopover
      v-model:open="open"
      :content="{ align: 'end' }"
    >
      <UButton
        color="neutral"
        variant="ghost"
        class="size-8"
        :aria-label="$t('locale.switch', localeObj)"
      >
        <template #trailing>
          <img
            :src="getFlagUrl(locale)"
            :alt="localeObj.name"
            class="size-5 object-cover rounded-full ring-1 ring-black/10 border border-gray-500"
          >
        </template>
      </UButton>

      <template #content>
        <ul class="flex min-w-36 flex-col p-1">
          <li
            v-for="localeItem in availableLocales"
            :key="localeItem.code"
          >
            <a
              class="flex items-center justify-between gap-3 rounded-md px-2.5 py-2.5 hover:bg-muted"
              :href="switchLocalePath(localeItem.code)"
              :aria-label="localeItem.name"
              :aria-current="localeItem.code === locale ? 'true' : undefined"
              :class="localeItem.code === locale && 'font-medium text-highlighted'"
              @click="choose($event, localeItem.code as Parameters<typeof switchLocalePath>[0])"
            >
              <span class="text-sm">
                {{ localeItem.name }}
              </span>
              <img
                :src="getFlagUrl(localeItem.code)"
                :alt="localeItem.name"
                class="size-5 object-cover rounded-full ring-1 ring-black/10"
              >
            </a>
          </li>
        </ul>
      </template>
    </UPopover>

    <template #fallback>
      <div class="h-8 w-8 animate-pulse bg-neutral-200 dark:bg-neutral-800 rounded-md" />
    </template>
  </ClientOnly>
</template>
