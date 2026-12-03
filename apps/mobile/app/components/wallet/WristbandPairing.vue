<script setup lang="ts">
import { operationsApi } from '@frigear-nu/operations/api'
import { OPERATION_WRISTBAND_NUMBER_MAX_LENGTH, operationWristbandNumberLast4 } from '@frigear-nu/operations/utils'
import type { OperationWristbandDto, OperationWristbandLookupDto } from '@frigear-nu/operations/utils'
import type { FrigearIdMatch, FrigearIdVerification } from '#shared/types/frigear-id'
import type { ScanOutcome } from '~/composables/useScanCheck'
import { isFrigearIdSearch } from '~/composables/useFrigearIdSearch'
import type { WristbandPairingOutcome } from '~/composables/useWristbandPairing'

// The scanner's wristband station (`/wallet/scan/wristband`), one step per screen: (1) find the person: scan their
// Frigear ID (checked by the website, so the band goes to the person who showed it) or "Type instead" their Frigear ID
// number, email or name and pick them; (2) hold their band to the phone to read its chip (skipped on a phone without
// NFC, and when `?chip=` brings a band looked up as not assigned); (3) type the number written on the back and pair
// it. The result fills the screen with a haptic, then "Next person" starts over.
//
// Clashes show up as early as they can be known, so nobody types a number for nothing: a person who wears a band at the
// operation already gets an amber warning on step 1 ("Replace it", after a confirm, goes on and the pairing replaces
// it); a chip that is someone's band (any status) gets a warning on step 2 right after the tap, and a typed number that
// is someone's band one on step 3. "Use it anyway" (after a confirm) pairs with `force`: the website revokes that band
// and the new one takes its number and chip. Every way of taking a band out of use asks exactly once: a band of the
// person's own that was confirmed on step 1 is not asked about again.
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

// Step 1: the person's active band at the operation (`undefined` while checking), and whether staff chose to replace it.
const existing = ref<OperationWristbandDto | null | undefined>(undefined)
const replacing = ref(false)
// Step 2: the chip that was looked up, the band that has it, and whether staff chose to take it over.
const checkedChip = ref<string | null>(null)
const chipHolder = ref<OperationWristbandDto | null>(null)
// Step 3: the band that has the typed number (the website said it is taken).
const numberHolder = ref<OperationWristbandDto | null>(null)
// Staff took a chip or number over: the pairing sends `force`.
const forcing = ref(false)

const steps = computed(() => nfcSupported.value === false ? 2 : 3)
const step = computed<'find' | 'chip' | 'number'>(() => {
  if (!person.value || existing.value === undefined || (existing.value && !replacing.value)) return 'find'
  if (nfcSupported.value !== false && (!chip.value || checkedChip.value !== chip.value || (chipHolder.value && !forcing.value))) return 'chip'
  return 'number'
})
const stepNumber = computed(() => step.value === 'find' ? 1 : step.value === 'chip' ? 2 : steps.value)
const stepTitle = computed(() => t(`app.wallet.pairing.steps.${step.value}`))

// A clash clears when its value changes.
watch(number, () => {
  if (clash.value?.field === 'number') clash.value = null
  numberHolder.value = null
})
watch(chip, (value) => {
  if (value && clash.value?.field === 'nfcUid') clash.value = null
  if (value) void checkChip(value)
}, { immediate: true })

function holderName(band: OperationWristbandDto) {
  return band.user?.name ?? band.user?.nickname ?? t('app.wallet.scan.id.noName')
}

// Whose band a chip or a printed number is at the operation.
function lookupBand(body: { nfcUid: string } | { number: string }) {
  return $fetch<OperationWristbandLookupDto>(operationsApi.admin.wristbandLookup(props.operationId), { method: 'POST', body })
}

// Step 1: whether the person wears a band at the operation already. If the check fails, the pairing still refuses a
// second band (and offers to replace it).
async function checkPerson(userId: number) {
  existing.value = undefined
  try {
    const page = await $fetch<{ items: OperationWristbandDto[] }>(operationsApi.admin.wristbands(props.operationId), {
      query: { userId, wristbandStatus: 'active', pageSize: 1 },
    })
    existing.value = page.items[0] ?? null
  }
  catch {
    existing.value = null
  }
  if (existing.value) void native.haptic('warning')
}

// Step 2: whose band the tapped chip is. If the check fails, the pairing still refuses a chip that is taken.
async function checkChip(uid: string) {
  chipHolder.value = null
  checkedChip.value = null
  try {
    chipHolder.value = (await lookupBand({ nfcUid: uid })).wristband
  }
  catch {
    chipHolder.value = null
  }
  if (chip.value !== uid) return
  checkedChip.value = uid
  if (chipHolder.value) void native.haptic(chipHolder.value.status === 'active' ? 'error' : 'warning')
}

// Replacing the person's active band (`band`, when known): it stops working, so ask first.
async function confirmReplace(band?: OperationWristbandDto | null) {
  return await native.confirm({
    title: band
      ? t('app.wallet.pairing.replace.titleBand', { name: personName.value, last4: operationWristbandNumberLast4(band.number) })
      : t('app.wallet.pairing.replace.title', { name: personName.value }),
    description: t('app.wallet.pairing.replace.description'),
    confirmLabel: t('app.wallet.pairing.replace.confirm'),
    destructive: true,
  })
}

// Step 1's "Replace it".
async function replaceExisting() {
  if (await confirmReplace(existing.value)) replacing.value = true
}

// "Use it anyway": the band is taken from its holder. Someone else's band asks; the person's own active band asks as a
// replacement unless that was confirmed on step 1; a band of theirs that is no longer active is not in use, so no ask.
async function confirmTakeOver(band: OperationWristbandDto) {
  if (person.value && band.userId === Number(person.value.user.id)) {
    if (band.status !== 'active' || replacing.value) return true
    if (!await confirmReplace(band)) return false
    replacing.value = true
    return true
  }
  return await native.confirm({
    title: t('app.wallet.pairing.taken.confirmTitle', { name: holderName(band) }),
    description: t('app.wallet.pairing.taken.confirmDescription', { name: personName.value }),
    confirmLabel: t('app.wallet.pairing.taken.useAnyway'),
    destructive: true,
  })
}

async function takeChip() {
  if (chipHolder.value && await confirmTakeOver(chipHolder.value)) forcing.value = true
}

async function takeNumber() {
  const band = numberHolder.value
  if (!band || !await confirmTakeOver(band)) return
  forcing.value = true
  await submit(false, band.id)
}

function tapAnother() {
  chip.value = null
  chipHolder.value = null
  checkedChip.value = null
  forcing.value = false
  if (isNative) void nextTick(() => chipReader.value?.read())
}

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
      await checkPerson(Number(result.identity.user.id))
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
  existing.value = undefined
  replacing.value = false
  checkedChip.value = null
  chipHolder.value = null
  numberHolder.value = null
  forcing.value = false
}

// Pairs the band. `takenNumber`: the id of the band staff took the typed number from ("Use it anyway" on step 3).
async function submit(replace = false, takenNumber?: string) {
  if (!person.value || !number.value.trim() || busy.value) return
  if (!chip.value && nfcSupported.value !== false) return
  busy.value = true
  try {
    // `force` takes every clashing value: when the chip was taken over, first make sure the number is not a third band's.
    if (forcing.value && !takenNumber) {
      const band = (await lookupBand({ number: number.value.trim() }).catch(() => null))?.wristband
      if (band && band.id !== chipHolder.value?.id) {
        numberHolder.value = band
        void native.haptic('warning')
        return
      }
    }
    const result = await pair({
      operationId: props.operationId,
      userId: Number(person.value.user.id),
      name: personName.value,
      number: number.value,
      nfcUid: chip.value,
      replace: replace || replacing.value,
      force: forcing.value,
    })
    if (result.field === 'number') {
      // Show whose band the number is, with "Use it anyway".
      const band = (await lookupBand({ number: number.value.trim() }).catch(() => null))?.wristband
      if (band) numberHolder.value = band
      else clash.value = result
      void native.haptic('warning')
      return
    }
    if (result.field) {
      clash.value = result
      void native.haptic('error')
      checkedChip.value = null
      chipHolder.value = null
      forcing.value = false
      chip.value = null
      return
    }
    show(result)
  }
  finally {
    busy.value = false
  }
}

// The website said the person wears a band already (step 1 could not tell): replace it, after a confirm.
async function replaceBand() {
  if (await confirmReplace()) await submit(true)
}

// The warning of a band that is someone else's: red while it is active, amber when it is lost or revoked.
function takenAlert(band: OperationWristbandDto) {
  return {
    color: band.status === 'active' ? 'error' as const : 'warning' as const,
    title: t('app.wallet.pairing.taken.title', { name: holderName(band) }),
    description: t('app.wallet.pairing.taken.description', { status: t(`app.wallet.owner.status.${band.status}`), last4: operationWristbandNumberLast4(band.number) }),
  }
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
        <USkeleton
          v-if="person && existing === undefined"
          class="h-32 w-full"
        />
        <template v-else-if="person && existing">
          <UAlert
            color="warning"
            variant="solid"
            icon="i-lucide-triangle-alert"
            :title="t('app.wallet.pairing.existing.title', { name: personName })"
            :description="t('app.wallet.pairing.existing.description', { last4: operationWristbandNumberLast4(existing.number) })"
            :ui="{ title: 'text-2xl font-bold', description: 'text-xl', icon: 'size-10' }"
            data-wristband-pairing-existing
          />
          <WalletScanAction
            :label="t('app.wallet.pairing.existing.replace')"
            :tooltip="t('app.wallet.pairing.replace.tooltip')"
            icon="i-lucide-replace"
            data-wristband-pairing-replace
            @click="replaceExisting"
          />
          <WalletScanAction
            secondary
            :label="t('app.wallet.pairing.startOver')"
            icon="i-lucide-rotate-ccw"
            @click="startOver"
          />
        </template>
        <template v-else-if="finding === 'camera'">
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

      <template v-else-if="step === 'chip'">
        <!-- 2: read the band's chip -->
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
          v-if="nfcSupported === null || (chip && checkedChip !== chip)"
          class="h-48 w-full"
        />
        <template v-else-if="chipHolder">
          <UAlert
            v-bind="takenAlert(chipHolder)"
            variant="solid"
            icon="i-lucide-triangle-alert"
            :ui="{ title: 'text-2xl font-bold', description: 'text-xl', icon: 'size-10' }"
            data-wristband-pairing-chip-taken
          />
          <WalletScanAction
            :label="t('app.wallet.pairing.taken.useAnyway')"
            :tooltip="t('app.wallet.pairing.taken.tooltip')"
            color="warning"
            icon="i-lucide-arrow-right-left"
            data-wristband-pairing-take-chip
            @click="takeChip"
          />
          <WalletScanAction
            secondary
            :label="t('app.wallet.pairing.taken.tapAnother')"
            icon="i-lucide-nfc"
            @click="tapAnother"
          />
        </template>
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
          v-if="!chipHolder"
          secondary
          :label="t('app.wallet.pairing.startOver')"
          icon="i-lucide-rotate-ccw"
          @click="startOver"
        />
      </template>

      <form
        v-else
        class="flex flex-col gap-4"
        data-wristband-pairing-form
        @submit.prevent="submit()"
      >
        <!-- 3: the number on the back, then pair -->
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
        <template v-if="numberHolder">
          <UAlert
            v-bind="takenAlert(numberHolder)"
            variant="solid"
            icon="i-lucide-triangle-alert"
            :ui="{ title: 'text-2xl font-bold', description: 'text-xl', icon: 'size-10' }"
            data-wristband-pairing-number-taken
          />
          <WalletScanAction
            :label="t('app.wallet.pairing.taken.useAnyway')"
            :tooltip="t('app.wallet.pairing.taken.tooltip')"
            color="warning"
            icon="i-lucide-arrow-right-left"
            :loading="busy"
            data-wristband-pairing-take-number
            @click="takeNumber"
          />
        </template>
        <WalletScanAction
          v-else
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
