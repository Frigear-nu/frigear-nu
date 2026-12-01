<script setup lang="ts">
// Reads a QR code: the native scanner of @capacitor/barcode-scanner on a device (one code per tap). In a desktop
// browser (`pnpm dev:sysgear`) there is no scanner: the button opens a field to paste what the QR code holds.
defineProps<{ label: string, loading?: boolean, variant?: 'solid' | 'outline' | 'soft' }>()
const emit = defineEmits<{ detect: [text: string] }>()

const { t } = useI18n()
const { isNative } = useCapacitor()
const showError = useErrorToast()
const scanning = ref(false)
const pasting = ref(false)
const pasted = ref('')

// The plugin's error codes: `…0006` the user closed the scanner, `…0007` the camera was denied.
const errorCode = (error: unknown) => (error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '')

async function scan() {
  if (!isNative) {
    pasting.value = true
    return
  }
  if (scanning.value) return
  scanning.value = true
  try {
    const { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } = await import('@capacitor/barcode-scanner')
    const result = await CapacitorBarcodeScanner.scanBarcode({
      hint: CapacitorBarcodeScannerTypeHint.QR_CODE,
      scanInstructions: t('app.scan.instructions'),
      cancelButtonAccessibilityLabel: t('app.scan.cancel'),
    })
    const text = result.ScanResult?.trim()
    if (text) emit('detect', text)
  }
  catch (error) {
    const code = errorCode(error)
    if (code.endsWith('0006')) return
    showError(error, code.endsWith('0007') ? t('app.scan.noCamera') : t('app.scan.failed'))
  }
  finally {
    scanning.value = false
  }
}

function submitPasted() {
  const text = pasted.value.trim()
  if (!text) return
  pasting.value = false
  pasted.value = ''
  emit('detect', text)
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <UButton
      :label="label"
      icon="i-lucide-scan-qr-code"
      size="xl"
      :variant="variant ?? 'solid'"
      block
      :loading="scanning || loading"
      @click="scan"
    />
    <div
      v-if="pasting"
      class="flex flex-col gap-2"
    >
      <UFormField
        :label="t('app.scan.pasteLabel')"
        :description="t('app.scan.pasteHint')"
      >
        <UTextarea
          v-model="pasted"
          :rows="3"
          class="w-full font-mono"
          autofocus
        />
      </UFormField>
      <UButton
        :label="t('app.scan.usePasted')"
        color="neutral"
        variant="outline"
        block
        :disabled="!pasted.trim()"
        @click="submitPasted"
      />
    </div>
  </div>
</template>
