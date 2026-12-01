<script setup lang="ts">
// Reads a festival wristband's chip (its NFC UID) with `useNfc()`: for the user's own band (`/wallet/wristband`) and for
// staff pairing a band at a station (the scanner's wristband mode). `v-model` is the UID read (uppercase hex) or `null`.
// Shown only on a phone that reads NFC chips (`useNfc().isSupported()`, checked by the page). A failed read shows a
// toast; cancelling keeps the chip read before.
const chip = defineModel<string | null>({ default: null })
// `label` / `tooltip` name the read button (the scanner's wristband modes); the user's own band by default.
defineProps<{ disabled?: boolean, label?: string, tooltip?: string }>()

const { t } = useI18n()
const nfc = useNfc()
const native = useNative()
const showError = useErrorToast()
const { isAndroid } = useCapacitor()

const reading = ref<AbortController | null>(null)

onBeforeUnmount(() => reading.value?.abort())

async function read() {
  if (reading.value) return
  const controller = new AbortController()
  reading.value = controller
  try {
    const id = await nfc.readTagId({ alertMessage: t('app.wallet.wristband.nfc.alert'), signal: controller.signal, timeout: 60_000 })
    if (id) {
      chip.value = id
      void native.haptic('success')
    }
  }
  catch (cause) {
    showError(cause, nfc.isNfcError(cause) ? t(`app.wallet.wristband.nfc.errors.${cause.code}`) : t('app.wallet.wristband.nfc.errors.failed'))
  }
  finally {
    reading.value = null
  }
}

defineExpose({ read })
</script>

<template>
  <div data-wristband-chip>
    <div
      v-if="chip"
      class="flex items-center gap-2"
    >
      <UBadge
        color="success"
        variant="subtle"
        icon="i-lucide-nfc"
        size="lg"
        :label="t('app.wallet.wristband.chipLast4', { last4: chip.slice(-4) })"
        data-wristband-chip-read
      />
      <TooltipButton
        :label="t('app.wallet.wristband.readAgain')"
        :tooltip="t('app.wallet.wristband.readAgainTooltip')"
        icon="i-lucide-rotate-ccw"
        color="neutral"
        variant="ghost"
        size="sm"
        :disabled="disabled"
        :loading="!!reading"
        @click="read"
      />
    </div>
    <div
      v-else-if="reading && isAndroid"
      class="flex flex-col gap-4 rounded-xl bg-elevated p-4"
    >
      <div class="flex items-center gap-4">
        <UIcon
          name="i-lucide-nfc"
          class="size-12 shrink-0 animate-pulse text-primary"
        />
        <p class="flex-1 text-xl font-semibold text-highlighted">
          {{ t('app.wallet.wristband.nfc.androidHint') }}
        </p>
      </div>
      <WalletScanAction
        secondary
        :label="t('app.wallet.wristband.nfc.cancel')"
        @click="reading?.abort()"
      />
    </div>
    <WalletScanAction
      v-else
      :label="label ?? t('app.wallet.wristband.readChip')"
      :tooltip="tooltip ?? t('app.wallet.wristband.readChipTooltip')"
      icon="i-lucide-nfc"
      :disabled="disabled"
      :loading="!!reading"
      @click="read"
    />
  </div>
</template>
