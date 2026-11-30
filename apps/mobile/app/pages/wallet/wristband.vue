<script setup lang="ts">
import { operationsApi } from '@frigear-nu/operations/api'
import { OPERATION_WRISTBAND_NUMBER_MAX_LENGTH, type OperationWristbandRegisterOption } from '@frigear-nu/operations/utils'
import { translate } from '@frigear-nu/ui/translated'
import type { WristbandOutcome } from '~/composables/useWristbandRegister'

// Adds the user's own festival wristband: the operation (chosen for them when there is only one), the number printed on
// the band (scanned from its barcode or typed), and, on a phone with NFC, the band's chip (its UID). The website
// refuses a second band at an operation and a band that is someone else's: staff sort those out. `?operation=<id>`
// picks the operation.
definePageMeta({
  mobile: { title: 'Add wristband', titleKey: 'app.wallet.wristband.title', largeTitle: false, pullToRefresh: false },
})

const { t, locale } = useI18n()
const format = useFormat()
const localePath = useLocalePath()
const route = useRoute()
const native = useNative()
const nfc = useNfc()
const register = useWristbandRegister()
const showError = useErrorToast()

const { data, error, refresh } = await useFetch<OperationWristbandRegisterOption[]>(operationsApi.me.wristbandRegister, {
  key: 'wallet-wristband-register',
  default: () => [],
})

const name = (option: OperationWristbandRegisterOption) => translate(option.operation.name, locale.value)
const open = computed(() => (data.value ?? []).filter(option => !option.myWristband))
const taken = computed(() => (data.value ?? []).filter(option => option.myWristband))
const items = computed(() => open.value.map(option => ({
  label: name(option),
  description: option.operation.endsAt
    ? `${format.date(option.operation.startsAt)} – ${format.date(option.operation.endsAt)}`
    : format.date(option.operation.startsAt),
  value: option.operation.id,
})))

// The operation from `?operation=`, the only one, or the user's choice.
const requested = typeof route.query.operation === 'string' ? route.query.operation : undefined
const operationId = ref<string | undefined>()
watch(open, (list) => {
  if (list.some(option => option.operation.id === operationId.value)) return
  operationId.value = list.find(option => option.operation.id === requested)?.operation.id ?? (list.length === 1 ? list[0]!.operation.id : undefined)
}, { immediate: true })

const number = ref('')
const chip = ref<string | null>(null)
const outcome = ref<WristbandOutcome | null>(null)
const busy = ref(false)

// The chip step shows only on a phone that reads NFC tags.
const nfcSupported = ref(false)
onMounted(async () => {
  nfcSupported.value = await nfc.isSupported()
})
const reading = ref<AbortController | null>(null)
const { isAndroid } = useCapacitor()

async function readChip() {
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
onBeforeUnmount(() => reading.value?.abort())

function onScan(code: string) {
  number.value = code.trim()
  void native.haptic('selection')
}

async function submit() {
  const id = operationId.value
  if (!id || !number.value.trim() || busy.value) return
  busy.value = true
  try {
    outcome.value = await register({ operationId: id, number: number.value, nfcUid: chip.value })
    void native.haptic(outcome.value.tone)
    if (outcome.value.wristband) {
      number.value = ''
      chip.value = null
      await refreshNuxtData(['wallet-wristbands', 'wallet-wristband-register'])
    }
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <UAlert
      v-if="error && !data?.length"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :title="t('app.wallet.wristband.loadError')"
      :actions="[{ label: t('app.wallet.wristbands.retry'), color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />

    <WalletScanResult
      v-if="outcome"
      :outcome="outcome"
    />

    <template v-if="!error || data?.length">
      <UEmpty
        v-if="!open.length && !outcome?.wristband"
        icon="i-lucide-watch"
        :title="taken.length ? t('app.wallet.wristband.done.title') : t('app.wallet.wristband.none.title')"
        :description="taken.length
          ? t('app.wallet.wristband.done.description', { operations: taken.map(name).join(', ') })
          : t('app.wallet.wristband.none.description')"
        :actions="[{ label: t('app.wallet.wristband.back'), to: localePath('/wallet'), color: 'neutral', variant: 'outline' }]"
        data-wristband-none
      />

      <UButton
        v-else-if="!open.length"
        :to="localePath('/wallet')"
        :label="t('app.wallet.wristband.back')"
        color="neutral"
        variant="outline"
        block
      />

      <form
        v-else
        class="flex flex-col gap-5"
        data-wristband-form
        @submit.prevent="submit"
      >
        <UFormField
          v-if="items.length > 1"
          :label="t('app.wallet.wristband.operation')"
          :description="t('app.wallet.wristband.operationHint')"
          required
        >
          <URadioGroup
            v-model="operationId"
            :items="items"
            variant="table"
            data-wristband-operations
          />
        </UFormField>
        <p
          v-else-if="open[0]"
          class="text-sm text-muted"
        >
          {{ t('app.wallet.wristband.for', { operation: name(open[0]) }) }}
        </p>

        <UFormField
          :label="t('app.wallet.wristband.number')"
          :description="t('app.wallet.wristband.numberHint')"
          required
        >
          <div class="flex flex-col gap-2">
            <UInput
              v-model="number"
              :placeholder="t('app.wallet.wristband.numberPlaceholder')"
              :maxlength="OPERATION_WRISTBAND_NUMBER_MAX_LENGTH"
              autocomplete="off"
              autocapitalize="off"
              size="xl"
              class="w-full"
              data-wristband-number
            />
            <WalletScanCamera
              hint="any"
              :paused="busy"
              :label="t('app.wallet.wristband.scanNumber')"
              :instructions="t('app.wallet.wristband.scanInstructions')"
              @detect="onScan"
            />
          </div>
        </UFormField>

        <UFormField
          v-if="nfcSupported"
          :label="t('app.wallet.wristband.chip')"
          :description="t('app.wallet.wristband.chipHint')"
          data-wristband-chip
        >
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
            />
            <TooltipButton
              :label="t('app.wallet.wristband.removeChip')"
              :tooltip="t('app.wallet.wristband.removeChipTooltip')"
              icon="i-lucide-x"
              color="neutral"
              variant="ghost"
              size="sm"
              @click="chip = null"
            />
          </div>
          <div
            v-else-if="reading && isAndroid"
            class="flex items-center gap-3 rounded-md bg-elevated p-3"
          >
            <UIcon
              name="i-lucide-nfc"
              class="size-6 shrink-0 animate-pulse text-primary"
            />
            <p class="flex-1 text-sm">
              {{ t('app.wallet.wristband.nfc.androidHint') }}
            </p>
            <UButton
              :label="t('app.wallet.wristband.nfc.cancel')"
              color="neutral"
              variant="outline"
              size="sm"
              @click="reading?.abort()"
            />
          </div>
          <TooltipButton
            v-else
            :label="t('app.wallet.wristband.readChip')"
            :tooltip="t('app.wallet.wristband.readChipTooltip')"
            icon="i-lucide-nfc"
            color="neutral"
            variant="outline"
            size="lg"
            block
            :loading="!!reading"
            @click="readChip"
          />
        </UFormField>

        <TooltipButton
          type="submit"
          :label="t('app.wallet.wristband.submit')"
          :tooltip="t('app.wallet.wristband.submitTooltip')"
          icon="i-lucide-plus"
          size="xl"
          block
          :loading="busy"
          :disabled="!operationId || !number.trim()"
          data-wristband-submit
        />
      </form>
    </template>
  </div>
</template>
