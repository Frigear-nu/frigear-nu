<script setup lang="ts">
// The scanner of the Wallet tab: one big square tile per scan mode the user may use (`useScanModes`), made for staff
// at night, in the rain, with wet fingers or gloves. Each tile opens its own page (`/wallet/scan/<mode>`). With only
// one mode it opens straight away; `?mode=` (an older deep link) does too.
definePageMeta({
  mobile: { title: 'Scan', titleKey: 'app.wallet.scan.title', largeTitle: false, pullToRefresh: false },
})

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { modes } = useScanModes()
// The NFC modes show only on a phone that reads chips: skeleton tiles until that is known, so none pops in.
const { ready, nfcSupported } = useScanReady()
const tiles = computed(() => modes.value.filter(mode => !mode.nfc || nfcSupported.value))

const open = (id: string) => localePath({ path: `/wallet/scan/${id}`, query: { ...route.query, mode: undefined } })
watch(ready, async () => {
  const requested = typeof route.query.mode === 'string' ? tiles.value.find(mode => mode.id === route.query.mode) : undefined
  const only = tiles.value.length === 1 ? tiles.value[0] : undefined
  if (requested ?? only) await navigateTo(open((requested ?? only)!.id), { replace: true })
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <div
      v-if="!ready"
      class="grid grid-cols-2 gap-4"
      aria-busy="true"
    >
      <USkeleton
        v-for="n in 4"
        :key="n"
        class="aspect-square min-h-38 rounded-2xl"
      />
    </div>
    <UEmpty
      v-else-if="!tiles.length"
      icon="i-lucide-scan-line"
      size="xl"
      :title="t('app.wallet.scan.none.title')"
      :description="t('app.wallet.scan.none.description')"
      :actions="[{ label: t('app.wallet.scan.none.back'), to: localePath('/wallet'), color: 'neutral', variant: 'outline', size: 'xl' }]"
    />
    <nav
      v-else
      class="grid grid-cols-2 gap-4"
      :aria-label="t('app.wallet.scan.title')"
      data-scan-modes
    >
      <NuxtLink
        v-for="mode in tiles"
        :key="mode.id"
        :to="open(mode.id)"
        class="flex aspect-square min-h-38 flex-col items-center justify-center gap-3 rounded-2xl bg-primary p-4 text-center text-inverted shadow-md outline-none ring-offset-2 ring-offset-default focus-visible:ring-4 focus-visible:ring-primary active:scale-95 active:opacity-90"
        :data-scan-mode="mode.id"
      >
        <UIcon
          :name="mode.icon"
          class="size-14 shrink-0"
        />
        <span class="text-2xl font-bold leading-tight">{{ t(`app.wallet.scan.modes.${mode.id}`) }}</span>
      </NuxtLink>
    </nav>
  </div>
</template>
