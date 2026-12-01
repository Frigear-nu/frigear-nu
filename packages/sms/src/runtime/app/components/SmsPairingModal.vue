<script setup lang="ts">
import { renderSVG } from 'uqr'
import type { SmsDeviceDto, SmsPairingDto } from '../../../types'
import { computed, useCopyToClipboard, useFormat, useModuleT } from '#imports'

defineOptions({ name: 'SmsPairingModal' })

/** Shows a pairing or unlock code once, as a QR code for the phone app and as text. */
const props = defineProps<{
  device: SmsDeviceDto
  pairing: SmsPairingDto
}>()

const emit = defineEmits<{ close: [] }>()

const t = useModuleT('sms')
const format = useFormat()
const { copy } = useCopyToClipboard()
const qr = computed(() => `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(props.pairing.qr, { border: 1 }))}`)
const unlock = computed(() => props.pairing.purpose === 'unlock')
</script>

<template>
  <UModal
    :title="unlock ? t('pairing.unlockTitle', 'Unlock {name}', { name: device.name }) : t('pairing.title', 'Pair {name}', { name: device.name })"
    :description="unlock
      ? t('pairing.unlockDescription', 'Scan it in the phone\'s settings to change what the phone does. Valid once, until {time}.', { time: format.time(pairing.expiresAt) })
      : t('pairing.description', 'Scan it with the phone app to pair the phone. Valid once, until {time}.', { time: format.time(pairing.expiresAt) })"
    @update:open="(open: boolean) => { if (!open) emit('close') }"
  >
    <template #body>
      <div class="flex flex-col items-center gap-4">
        <img
          :src="qr"
          :alt="t('pairing.qrAlt', 'Pairing QR code')"
          class="size-56 rounded-md bg-white p-2"
        >
        <div class="flex w-full items-center gap-2">
          <UInput
            :model-value="pairing.code"
            readonly
            class="flex-1 font-mono"
            :aria-label="t('pairing.code', 'Code')"
          />
          <TooltipButton
            icon="i-lucide-copy"
            color="neutral"
            variant="outline"
            :aria-label="t('pairing.copy', 'Copy code')"
            :tooltip="t('pairing.copyHint', 'Copies the code to type into the phone app')"
            @click="copy(pairing.code)"
          />
        </div>
        <p class="text-xs text-muted">
          {{ t('pairing.once', 'This code is shown only now. Make a new one if it expires.') }}
        </p>
      </div>
    </template>
    <template #footer>
      <UButton
        :label="t('pairing.done', 'Done')"
        class="ms-auto"
        @click="emit('close')"
      />
    </template>
  </UModal>
</template>
