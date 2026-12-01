<script setup lang="ts">
import { OPERATION_WRISTBAND_NUMBER_MAX_LENGTH } from '@frigear-nu/operations/utils'
import type { FrigearIdMatch, FrigearIdVerification } from '#shared/types/frigear-id'
import type { ScanOutcome } from '~/composables/useScanCheck'
import { isFrigearIdSearch } from '~/composables/useFrigearIdSearch'
import type { WristbandPairingOutcome } from '~/composables/useWristbandPairing'

// The scanner's wristband station (`/wallet/scan/wristband`), one step per screen: (1) find the person: scan their
// Frigear ID (checked by the website, so the band goes to the person who showed it) or "Type instead" their Frigear ID
// number, email or name and pick them; (2) hold their band to the phone to read its chip (skipped on a phone without
// NFC, and when `?chip=` brings a band looked up as not assigned); (3) type the number written on the back and pair
// it. The result fills the screen with a haptic, then "Next person" starts over. A person with a band already can have
// it replaced (after a confirm); a number or chip that is another band's sends staff back to that step.
const props = defineProps<{ operationId: string }>()

const { t } = useI18n()
const route = useRoute()
const native = useNative()
const nfc = useNfc()
const host = useMobileHost()
const check = useScanCheck()
const search = useFrigearIdSearch()
const pair = useWristbandPairing()
const { isNative } = useCapacitor()

// Whether this phone reads NFC chips: `null` while checking.
const nfcSupported = ref<boolean | null>(null)
onMounted(async () => {
  nfcSupported.value = await nfc.isSupported()
})

// A band looked up as not assigned (`?operation=…&chip=…` from "Whose band?"), for that operation only.
const queryChip = typeof route.query.chip === 'string' && route.query.chip && route.query.operation === props.operationId ? route.query.chip : null

const person = ref<FrigearIdVerification | null>(null)
const personName = computed(() => person.value?.user.name ?? t('app.wallet.scan.id.noName'))
const avatar = computed(() => person.value?.user.avatar ? host.url(person.value.user.avatar) : undefined)
const chip = ref<string | null>(queryChip)
const number = ref('')
// The result screen (paired, a band they have already, or a refusal) and a clash shown on its own step.
const outcome = ref<WristbandPairingOutcome | ScanOutcome | null>(null)
const clash = ref<WristbandPairingOutcome | null>(null)
const pairing = computed(() => outcome.value && !('mode' in outcome.value) ? outcome.value : null)
const finding = ref<'camera' | 'type'>('camera')
const manual = ref('')
const matches = ref<FrigearIdMatch[]>([])
const busy = ref(false)

const steps = computed(() => nfcSupported.value === false ? 2 : 3)
const step = computed<'find' | 'chip' | 'number'>(() => {
  if (!person.value) return 'find'
  if (nfcSupported.value !== false && !chip.value) return 'chip'
  return 'number'
})
const stepNumber = computed(() => step.value === 'find' ? 1 : step.value === 'chip' ? 2 : steps.value)
const stepTitle = computed(() => t(`app.wallet.pairing.steps.${step.value}`))

// A clash clears when its value changes.
watch(number, () => {
  if (clash.value?.field === 'number') clash.value = null
})
watch(chip, (value) => {
  if (value && clash.value?.field === 'nfcUid') clash.value = null
})

// On a phone, the chip step starts reading straight away: one tap less with wet fingers.
const chipReader = useTemplateRef<{ read: () => Promise<void> }>('chipReader')
watch(step, async (value) => {
  if (value !== 'chip' || !isNative) return
  await nextTick()
  void chipReader.value?.read()
})

// The camera reads the same code many times a second: a repeat within a few seconds is ignored.
const REPEAT_MS = 3000
let last: { code: string, at: number } | null = null

function show(result: WristbandPairingOutcome | ScanOutcome) {
  outcome.value = result
  void native.haptic(result.tone)
}

async function findPerson(value: string, typed = false) {
  const code = value.trim()
  if (!code || busy.value) return
  if (!typed && last && last.code === code && Date.now() - last.at < REPEAT_MS) return
  last = { code, at: Date.now() }
  matches.value = []
  busy.value = true
  try {
    if (typed && isFrigearIdSearch(code)) {
      const found = await search(code)
      if ('matches' in found) {
        matches.value = found.matches
        void native.haptic('selection')
      }
      else {
        show(found.outcome)
      }
      return
    }
    const result = await check('frigear-id', code)
    manual.value = ''
    if (result.identity) {
      person.value = result.identity
      void native.haptic('success')
    }
    else {
      show(result)
    }
  }
  finally {
    busy.value = false
  }
}

// A person picked from the matches of a typed email or name: verified by their Frigear ID number.
function pickMatch(match: FrigearIdMatch) {
  void findPerson(match.id, true)
}

function startOver() {
  person.value = null
  chip.value = null
  number.value = ''
  manual.value = ''
  matches.value = []
  outcome.value = null
  clash.value = null
  finding.value = 'camera'
  last = null
}

async function submit(replace = false) {
  if (!person.value || !number.value.trim() || busy.value) return
  if (!chip.value && nfcSupported.value !== false) return
  busy.value = true
  try {
    const result = await pair({
      operationId: props.operationId,
      userId: Number(person.value.user.id),
      name: personName.value,
      number: number.value,
      nfcUid: chip.value,
      replace,
    })
    if (result.field) {
      clash.value = result
      void native.haptic('error')
      if (result.field === 'nfcUid') chip.value = null
      return
    }
    show(result)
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

// After a refusal that is not about the person or the band: back to the step it came from.
function tryAgain() {
  outcome.value = null
}
</script>

<template>
  <div
    class="flex flex-col gap-5"
    data-wristband-pairing
  >
    <WalletScanResult
      v-if="outcome"
      :outcome="outcome"
      fill
    >
      <template v-if="pairing?.wristband">
        <WalletScanAction
          :label="t('app.wallet.pairing.nextPerson')"
          icon="i-lucide-user-plus"
          data-wristband-pairing-next
          @click="startOver"
        />
      </template>
      <template v-else-if="pairing?.code === 'wristband_active_exists' && person">
        <WalletScanAction
          :label="t('app.wallet.pairing.replace.confirm')"
          :tooltip="t('app.wallet.pairing.replace.tooltip')"
          icon="i-lucide-replace"
          color="error"
          :loading="busy"
          data-wristband-pairing-replace
          @click="replaceBand"
        />
        <WalletScanAction
          secondary
          :label="t('app.wallet.pairing.startOver')"
          icon="i-lucide-rotate-ccw"
          @click="startOver"
        />
      </template>
      <WalletScanAction
        v-else
        :label="t('app.wallet.pairing.tryAgain')"
        icon="i-lucide-rotate-ccw"
        @click="tryAgain"
      />
    </WalletScanResult>

    <template v-else>
      <div
        class="flex items-center gap-4"
        data-wristband-pairing-step
      >
        <span class="shrink-0 rounded-xl bg-inverted px-4 py-2 text-3xl font-black text-inverted tabular-nums">
          {{ stepNumber }} / {{ steps }}
        </span>
        <span class="text-2xl font-bold leading-tight text-highlighted">{{ stepTitle }}</span>
      </div>

      <div
        v-if="person"
        class="flex items-center gap-4 rounded-xl border-2 border-default p-4"
      >
        <UAvatar
          :src="avatar"
          :alt="personName"
          icon="i-lucide-user"
          size="3xl"
        />
        <div class="min-w-0 flex-1">
          <p class="text-2xl font-bold leading-tight break-words text-highlighted">
            {{ personName }}
          </p>
          <p class="text-lg text-toned tabular-nums">
            {{ t('app.wallet.id.number', { id: person.user.id }) }}
          </p>
        </div>
      </div>

      <!-- 1: find the person -->
      <template v-if="step === 'find'">
        <template v-if="finding === 'camera'">
          <WalletScanCamera
            :paused="busy"
            @detect="findPerson"
          />
          <WalletScanAction
            secondary
            :label="t('app.wallet.scan.typeInstead')"
            icon="i-lucide-keyboard"
            data-scan-type
            @click="finding = 'type'"
          />
        </template>
        <template v-else>
          <form
            class="flex flex-col gap-4"
            @submit.prevent="findPerson(manual, true)"
          >
            <label
              for="pairing-manual"
              class="text-xl font-bold text-highlighted"
            >
              {{ t('app.wallet.scan.manual.lookup') }}
            </label>
            <UInput
              id="pairing-manual"
              v-model="manual"
              autocomplete="off"
              autocapitalize="off"
              autofocus
              size="xl"
              class="w-full"
              :ui="{ base: 'min-h-16 text-2xl' }"
              data-scan-manual
            />
            <WalletScanAction
              type="submit"
              :label="t('app.wallet.scan.manual.submit')"
              icon="i-lucide-search"
              :loading="busy"
              :disabled="!manual.trim()"
            />
          </form>
          <WalletFrigearIdMatches
            v-if="matches.length"
            :matches="matches"
            :disabled="busy"
            @pick="pickMatch"
          />
          <WalletScanAction
            secondary
            :label="t('app.wallet.scan.useCamera')"
            icon="i-lucide-camera"
            @click="finding = 'camera'"
          />
        </template>
      </template>

      <!-- 2: read the band's chip -->
      <template v-else-if="step === 'chip'">
        <UAlert
          v-if="clash?.field === 'nfcUid'"
          color="error"
          variant="solid"
          icon="i-lucide-circle-x"
          :title="clash.title"
          :description="clash.description"
          :ui="{ title: 'text-xl font-bold', description: 'text-lg', icon: 'size-8' }"
        />
        <USkeleton
          v-if="nfcSupported === null"
          class="h-48 w-full"
        />
        <template v-else>
          <div class="flex flex-col items-center gap-4 rounded-2xl bg-elevated p-6 text-center">
            <UIcon
              name="i-lucide-nfc"
              class="size-28 text-primary"
            />
            <p class="text-2xl font-bold text-highlighted">
              {{ t('app.wallet.pairing.chipPrompt') }}
            </p>
          </div>
          <WalletWristbandChip
            ref="chipReader"
            v-model="chip"
            :label="t('app.wallet.pairing.readChip')"
            :disabled="busy"
            data-wristband-pairing-chip
          />
        </template>
        <WalletScanAction
          secondary
          :label="t('app.wallet.pairing.startOver')"
          icon="i-lucide-rotate-ccw"
          @click="startOver"
        />
      </template>

      <!-- 3: the number on the back, then pair -->
      <form
        v-else
        class="flex flex-col gap-4"
        data-wristband-pairing-form
        @submit.prevent="submit()"
      >
        <p
          v-if="nfcSupported === false"
          class="text-lg font-semibold text-highlighted"
        >
          {{ t('app.wallet.pairing.noNfc') }}
        </p>
        <label
          for="pairing-number"
          class="text-xl font-bold text-highlighted"
        >
          {{ t('app.wallet.pairing.numberPrompt') }}
        </label>
        <UInput
          id="pairing-number"
          v-model="number"
          :maxlength="OPERATION_WRISTBAND_NUMBER_MAX_LENGTH"
          inputmode="numeric"
          autocomplete="off"
          autocapitalize="off"
          autofocus
          size="xl"
          class="w-full"
          :ui="{ base: 'min-h-20 text-center text-4xl font-bold tracking-widest tabular-nums' }"
          data-wristband-pairing-number
        />
        <UAlert
          v-if="clash?.field === 'number'"
          color="error"
          variant="solid"
          icon="i-lucide-circle-x"
          :title="clash.title"
          :description="clash.description"
          :ui="{ title: 'text-xl font-bold', description: 'text-lg', icon: 'size-8' }"
        />
        <WalletScanAction
          type="submit"
          :label="t('app.wallet.pairing.submit')"
          :tooltip="t('app.wallet.pairing.submitTooltip', { name: personName })"
          icon="i-lucide-link"
          :loading="busy"
          :disabled="!number.trim()"
          data-wristband-pairing-submit
        />
        <WalletScanAction
          secondary
          :label="t('app.wallet.pairing.startOver')"
          icon="i-lucide-rotate-ccw"
          @click="startOver"
        />
      </form>
    </template>
  </div>
</template>
