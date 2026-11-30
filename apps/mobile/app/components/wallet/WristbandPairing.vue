<script setup lang="ts">
import { operationsApi } from '@frigear-nu/operations/api'
import { OPERATION_WRISTBAND_NUMBER_MAX_LENGTH, type OperationWristbandOperationDto } from '@frigear-nu/operations/utils'
import { translate } from '@frigear-nu/ui/translated'
import type { FrigearIdVerification } from '#shared/types/frigear-id'
import type { ScanOutcome } from '~/composables/useScanCheck'
import type { WristbandPairingOutcome } from '~/composables/useWristbandPairing'

// The scanner's wristband mode: a station where staff pair festival wristbands with people, one after another. Staff
// pick the operation (remembered on this phone; `?operation=` picks one), scan the person's Frigear ID (checked by the
// website, so the band goes to the person who showed it), hold the person's band to the phone to read its chip (on a
// phone without NFC the number alone), type the number written on the back and pair it. The result shows with a haptic,
// then the station is ready for the next person. A person with a band already can have it replaced (after a confirm);
// a number or chip that is another band's says which.
const { t, locale } = useI18n()
const format = useFormat()
const route = useRoute()
const native = useNative()
const nfc = useNfc()
const host = useMobileHost()
const check = useScanCheck()
const pair = useWristbandPairing()

const { data: operations, status, error, refresh } = useLazyFetch<OperationWristbandOperationDto[]>(operationsApi.admin.wristbandOperations, {
  key: 'wallet-pairing-operations',
  default: () => [],
})

const name = (operation: OperationWristbandOperationDto) => translate(operation.name, locale.value)
const operationItems = computed(() => (operations.value ?? []).map(operation => ({
  label: name(operation),
  description: operation.endsAt ? `${format.date(operation.startsAt)} – ${format.date(operation.endsAt)}` : format.date(operation.startsAt),
  value: operation.id,
})))

// The operation from `?operation=`, the last one used on this phone, or the only one.
const STORAGE_KEY = 'frigear:wallet:pairing-operation'
const remembered = (): string | undefined => {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? undefined
  }
  catch {
    return undefined
  }
}
const requested = typeof route.query.operation === 'string' ? route.query.operation : undefined
const operationId = ref<string | undefined>()
watch(operations, (list) => {
  if (!list?.length || list.some(operation => operation.id === operationId.value)) return
  const preferred = [requested, remembered()].find(id => id && list.some(operation => operation.id === id))
  operationId.value = preferred ?? (list.length === 1 ? list[0]!.id : undefined)
}, { immediate: true })
watch(operationId, (id) => {
  if (!id) return
  try {
    localStorage.setItem(STORAGE_KEY, id)
  }
  catch {
    // Private mode or storage off: the station asks again next time.
  }
})
const operation = computed(() => (operations.value ?? []).find(item => item.id === operationId.value))

// Whether this phone reads NFC chips: `null` while checking.
const nfcSupported = ref<boolean | null>(null)
onMounted(async () => {
  nfcSupported.value = await nfc.isSupported()
})

const person = ref<FrigearIdVerification | null>(null)
const personName = computed(() => person.value?.user.name ?? t('app.wallet.scan.id.noName'))
const avatar = computed(() => person.value?.user.avatar ? host.url(person.value.user.avatar) : undefined)
const chip = ref<string | null>(null)
const number = ref('')
const outcome = ref<WristbandPairingOutcome | ScanOutcome | null>(null)
const pairing = computed(() => outcome.value && !('mode' in outcome.value) ? outcome.value : null)
const manual = ref('')
const busy = ref(false)
// A clash shows on its field until that value changes.
watch([number, chip], ([nextNumber, nextChip], [previousNumber, previousChip]) => {
  const field = pairing.value?.field
  if ((field === 'number' && nextNumber !== previousNumber) || (field === 'nfcUid' && nextChip && nextChip !== previousChip)) outcome.value = null
})

// The camera reads the same code many times a second: a repeat within a few seconds is ignored.
const REPEAT_MS = 3000
let last: { code: string, at: number } | null = null

async function scanPerson(value: string, typed = false) {
  const code = value.trim()
  if (!code || busy.value) return
  if (!typed && last && last.code === code && Date.now() - last.at < REPEAT_MS) return
  last = { code, at: Date.now() }
  busy.value = true
  try {
    const result = await check('frigear-id', code)
    manual.value = ''
    if (result.identity) {
      person.value = result.identity
      outcome.value = null
      void native.haptic('selection')
    }
    else {
      outcome.value = result
      void native.haptic(result.tone)
    }
  }
  finally {
    busy.value = false
  }
}

function reset() {
  person.value = null
  chip.value = null
  number.value = ''
  last = null
}

const canPair = computed(() => !!operationId.value && !!person.value && !!number.value.trim() && (!!chip.value || nfcSupported.value === false))

async function submit(replace = false) {
  const id = operationId.value
  if (!id || !person.value || !canPair.value || busy.value) return
  busy.value = true
  try {
    const result = await pair({
      operationId: id,
      userId: Number(person.value.user.id),
      name: personName.value,
      number: number.value,
      nfcUid: chip.value,
      replace,
    })
    outcome.value = result
    void native.haptic(result.tone)
    if (result.wristband) reset()
    else if (result.field === 'nfcUid') chip.value = null
  }
  finally {
    busy.value = false
  }
}

async function replaceBand() {
  const confirmed = await native.confirm({
    title: t('app.wallet.pairing.replace.title', { name: personName.value }),
    description: t('app.wallet.pairing.replace.description'),
    confirmLabel: t('app.wallet.pairing.replace.confirm'),
    destructive: true,
  })
  if (confirmed) await submit(true)
}
</script>

<template>
  <div
    class="flex flex-col gap-4"
    data-wristband-pairing
  >
    <div
      v-if="status === 'pending' && !operations?.length"
      class="flex flex-col gap-3"
    >
      <USkeleton class="h-10 w-full" />
      <USkeleton class="h-12 w-full" />
    </div>

    <UAlert
      v-else-if="error && !operations?.length"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :title="t('app.wallet.pairing.loadError')"
      :actions="[{ label: t('app.wallet.wristbands.retry'), color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />

    <UEmpty
      v-else-if="!operations?.length"
      icon="i-lucide-tent"
      :title="t('app.wallet.pairing.none.title')"
      :description="t('app.wallet.pairing.none.description')"
      data-wristband-pairing-none
    />

    <template v-else>
      <UFormField
        v-if="operationItems.length > 1"
        :label="t('app.wallet.wristband.operation')"
        required
      >
        <USelect
          v-model="operationId"
          :items="operationItems"
          :placeholder="t('app.wallet.pairing.pickOperation')"
          size="xl"
          class="w-full"
          data-wristband-pairing-operation
        />
      </UFormField>
      <p
        v-else-if="operation"
        class="text-sm text-muted"
      >
        {{ t('app.wallet.pairing.at', { operation: name(operation) }) }}
      </p>

      <template v-if="operationId">
        <WalletScanResult
          v-if="outcome"
          :outcome="outcome"
        />
        <TooltipButton
          v-if="pairing?.code === 'wristband_active_exists' && person"
          :label="t('app.wallet.pairing.replace.confirm')"
          :tooltip="t('app.wallet.pairing.replace.tooltip')"
          icon="i-lucide-replace"
          color="error"
          variant="outline"
          size="xl"
          block
          :loading="busy"
          data-wristband-pairing-replace
          @click="replaceBand"
        />

        <template v-if="!person">
          <p class="font-medium text-highlighted">
            {{ t('app.wallet.pairing.scanPerson') }}
          </p>
          <WalletScanCamera
            :paused="busy"
            @detect="scanPerson"
          />
          <form
            class="flex gap-2"
            @submit.prevent="scanPerson(manual, true)"
          >
            <UInput
              v-model="manual"
              :placeholder="t('app.wallet.scan.manual.placeholder')"
              :aria-label="t('app.wallet.scan.manual.label')"
              autocomplete="off"
              autocapitalize="off"
              class="flex-1"
            />
            <UButton
              type="submit"
              color="neutral"
              variant="outline"
              :loading="busy"
              :disabled="!manual.trim()"
              :label="t('app.wallet.scan.manual.submit')"
            />
          </form>
        </template>

        <form
          v-else
          class="flex flex-col gap-5"
          data-wristband-pairing-form
          @submit.prevent="submit()"
        >
          <div class="flex items-center gap-3 rounded-lg border border-default p-3">
            <UAvatar
              :src="avatar"
              :alt="personName"
              icon="i-lucide-user"
              size="xl"
            />
            <div class="min-w-0 flex-1">
              <p class="truncate font-semibold text-highlighted">
                {{ personName }}
              </p>
              <p class="text-sm text-muted tabular-nums">
                {{ t('app.wallet.id.number', { id: person.user.id }) }}
              </p>
            </div>
            <TooltipButton
              :label="t('app.wallet.pairing.otherPerson')"
              :tooltip="t('app.wallet.pairing.otherPersonTooltip')"
              icon="i-lucide-x"
              color="neutral"
              variant="ghost"
              size="sm"
              :disabled="busy"
              @click="reset(); outcome = null"
            />
          </div>

          <UFormField
            :label="t('app.wallet.wristband.chip')"
            :description="nfcSupported === false ? undefined : t('app.wallet.pairing.chipHint')"
            :error="pairing?.field === 'nfcUid' ? pairing.title : undefined"
            :required="nfcSupported !== false"
          >
            <USkeleton
              v-if="nfcSupported === null"
              class="h-12 w-full"
            />
            <UAlert
              v-else-if="!nfcSupported"
              color="neutral"
              variant="subtle"
              icon="i-lucide-nfc"
              :description="t('app.wallet.pairing.noNfc')"
            />
            <WalletWristbandChip
              v-else
              v-model="chip"
              :disabled="busy"
            />
          </UFormField>

          <UFormField
            :label="t('app.wallet.wristband.number')"
            :description="t('app.wallet.pairing.numberHint')"
            :error="pairing?.field === 'number' ? pairing.title : undefined"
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
              data-wristband-pairing-number
            />
          </UFormField>

          <TooltipButton
            type="submit"
            :label="t('app.wallet.pairing.submit')"
            :tooltip="t('app.wallet.pairing.submitTooltip', { name: personName })"
            icon="i-lucide-link"
            size="xl"
            block
            :loading="busy"
            :disabled="!canPair"
            data-wristband-pairing-submit
          />
        </form>
      </template>
    </template>
  </div>
</template>
