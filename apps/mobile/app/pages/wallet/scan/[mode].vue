<script setup lang="ts">
import { isScanCheckMode, type ScanMode } from '~/composables/useScanModes'

// One scan mode on its own screen: a big button back to the tiles (or the Wallet, when this is the user's only mode),
// the mode's name, then its one current step. Frigear ID, ticket and shift check a scanned or typed code
// (`WalletScanCheck`); `wristband` pairs a band at a station (`WalletWristbandPairing`) and `band-owner` shows whose a
// tapped band is (`WalletWristbandOwner`), both for an operation (`WalletWristbandOperation`). A mode the user may
// not use goes back to the tiles.
definePageMeta({
  mobile: { title: 'Scan', titleKey: 'app.wallet.scan.title', largeTitle: false, pullToRefresh: false },
})

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
await useAuthorization().ensure()
const { modes } = useScanModes()
// The tiles: the NFC modes count only on a phone that reads chips (as the tiles page).
const nfcSupported = await useNfc().isSupported().catch(() => false)
const tiles = computed(() => modes.value.filter(item => !item.nfc || nfcSupported))

const mode = computed(() => modes.value.find(item => item.id === route.params.mode))
if (!mode.value) await navigateTo(localePath('/wallet/scan'), { replace: true })
const id = computed(() => mode.value?.id as ScanMode)
const back = computed(() => tiles.value.length > 1 ? localePath('/wallet/scan') : localePath('/wallet'))
</script>

<template>
  <div
    v-if="mode"
    class="flex flex-col gap-5 text-lg"
    :data-scan-page="id"
  >
    <UButton
      :to="back"
      :label="tiles.length > 1 ? t('app.wallet.scan.back') : t('app.wallet.scan.none.back')"
      icon="i-lucide-arrow-left"
      color="neutral"
      variant="outline"
      size="xl"
      class="min-h-14 self-start px-5 text-xl font-semibold ring-2"
      :ui="{ leadingIcon: 'size-7' }"
      data-scan-back
    />

    <h1 class="flex items-center gap-3 text-3xl font-black text-highlighted">
      <UIcon
        :name="mode.icon"
        class="size-10 shrink-0 text-primary"
      />
      {{ t(`app.wallet.scan.modes.${id}`) }}
    </h1>

    <WalletScanCheck
      v-if="isScanCheckMode(id)"
      :key="id"
      :mode="id"
    />
    <WalletWristbandOperation
      v-else
      v-slot="{ operationId }"
    >
      <WalletWristbandPairing
        v-if="id === 'wristband'"
        :key="`pairing-${operationId}`"
        :operation-id="operationId"
      />
      <WalletWristbandOwner
        v-else
        :key="`owner-${operationId}`"
        :operation-id="operationId"
      />
    </WalletWristbandOperation>
  </div>
</template>
