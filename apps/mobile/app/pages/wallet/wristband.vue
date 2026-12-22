<script setup lang="ts">
import { operationsApi } from '@frigear-nu/operations/api'
import { OPERATION_WRISTBAND_NUMBER_MAX_LENGTH, type OperationWristbandRegisterOption } from '@frigear-nu/operations/utils'
import { translate } from '@frigear-nu/ui/translated'
import type { WristbandOutcome } from '~/composables/useWristbandRegister'

// Adds the user's own festival wristband: (1) the operation (chosen for them when there is only one), (2) the band's
// chip, read by holding the band to the phone (required: a typed number alone cannot claim a band), (3) the number
// written on the back of the band, (4) submit. A phone that cannot read NFC chips gets no form: staff add the band. The
// website refuses a second band at an operation and a band that is someone else's: staff sort those out.
// `?operation=<id>` picks the operation.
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

const { data, status, error, refresh } = useFetch<OperationWristbandRegisterOption[]>(operationsApi.me.wristbandRegister, {
  key: 'wallet-wristband-register',
  default: () => [],
})

const loading = computed(() => status.value === 'pending' && !data.value?.length)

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

// Whether this phone reads NFC chips: `null` while checking (a skeleton shows).
const nfcSupported = ref<boolean | null>(null)
onMounted(async () => {
  nfcSupported.value = await nfc.isSupported()
})

const chip = ref<string | null>(null)
const number = ref('')
const outcome = ref<WristbandOutcome | null>(null)
const busy = ref(false)

async function submit() {
  const id = operationId.value
  if (!id || !chip.value || !number.value.trim() || busy.value) return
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
      <div
        v-if="loading || (open.length && nfcSupported === null)"
        class="flex flex-col gap-3"
      >
        <USkeleton class="h-5 w-2/3" />
        <USkeleton class="h-12 w-full" />
        <USkeleton class="h-12 w-full" />
      </div>

      <UEmpty
        v-else-if="!open.length && !outcome?.wristband"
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

      <UEmpty
        v-else-if="!nfcSupported"
        icon="i-lucide-nfc"
        :title="t('app.wallet.wristband.noNfc.title')"
        :description="t('app.wallet.wristband.noNfc.description')"
        :actions="[{ label: t('app.wallet.wristband.back'), to: localePath('/wallet'), color: 'neutral', variant: 'outline' }]"
        data-wristband-no-nfc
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
          :label="t('app.wallet.wristband.chip')"
          :description="t('app.wallet.wristband.chipHint')"
          required
        >
          <WalletWristbandChip
            v-model="chip"
            :disabled="busy"
          />
        </UFormField>

        <UFormField
          :label="t('app.wallet.wristband.number')"
          :description="t('app.wallet.wristband.numberHint')"
          required
        >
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
        </UFormField>

        <TooltipButton
          type="submit"
          :label="t('app.wallet.wristband.submit')"
          :tooltip="t('app.wallet.wristband.submitTooltip')"
          icon="i-lucide-plus"
          size="xl"
          block
          :loading="busy"
          :disabled="!operationId || !chip || !number.trim()"
          data-wristband-submit
        />
      </form>
    </template>
  </div>
</template>
