<script setup lang="ts">
import type { Permission } from '@frigear-nu/auth/access'
import { FRIGEAR_ID_LOOKUP_PERMISSION, FRIGEAR_ID_PREFIX, type ScanCheckMode } from '~/composables/useScanModes'
import type { ScanOutcome } from '~/composables/useScanCheck'
import { isFrigearIdSearch } from '~/composables/useFrigearIdSearch'
import type { FrigearIdMatch } from '#shared/types/frigear-id'

// One scan mode that checks a code (Frigear ID, ticket, shift pass), one thing on screen at a time: the camera with one
// "Type instead" button, or the typing screen, or the result (full width, green, amber or red) with one "Scan next"
// button. A Frigear ID code is always checked as one when the user may check IDs, whatever the mode. A repeat of the
// same code within a few seconds is ignored. In the Frigear ID mode wristband staff may type the person's Frigear ID
// number, email or name (a name lists the matches to pick from); anyone else is told to scan the QR code.
const props = defineProps<{ mode: ScanCheckMode }>()

const { t } = useI18n()
const native = useNative()
const { isNative } = useCapacitor()
const check = useScanCheck()
const search = useFrigearIdSearch()
const { can } = useAuthorization()
const { modes } = useScanModes()

const camera = useTemplateRef<{ scan: () => Promise<void> }>('camera')
const screen = ref<'camera' | 'type'>('camera')
const outcome = ref<ScanOutcome | null>(null)
const matches = ref<FrigearIdMatch[]>([])
const manual = ref('')
const busy = ref(false)

const canLookUp = computed(() => props.mode === 'frigear-id' && can(FRIGEAR_ID_LOOKUP_PERMISSION as Permission))
const typeLabel = computed(() => canLookUp.value ? t('app.wallet.scan.manual.lookup') : t('app.wallet.scan.manual.code'))

// The camera reads the same code many times a second while it stays in view: a repeat of the last code within a few
// seconds is ignored, until a different code is scanned.
const REPEAT_MS = 3000
let last: { code: string, at: number } | null = null

function show(result: ScanOutcome) {
  outcome.value = result
  void native.haptic(result.tone)
}

async function scan(value: string, typed = false) {
  const code = value.trim()
  if (!code || busy.value) return
  if (!typed && last && last.code === code && Date.now() - last.at < REPEAT_MS) return
  last = { code, at: Date.now() }
  matches.value = []
  busy.value = true
  try {
    if (typed && props.mode === 'frigear-id' && isFrigearIdSearch(code)) {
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
    const target: ScanCheckMode = code.startsWith(FRIGEAR_ID_PREFIX) && modes.value.some(item => item.id === 'frigear-id') ? 'frigear-id' : props.mode
    show(await check(target, code))
    manual.value = ''
  }
  finally {
    busy.value = false
  }
}

// A person picked from the matches of a typed email or name: verified by their Frigear ID number.
function pick(match: FrigearIdMatch) {
  void scan(match.id, true)
}

// "Scan next": back to the camera; on a phone the native scanner opens straight away.
async function next() {
  outcome.value = null
  matches.value = []
  screen.value = 'camera'
  if (!isNative) return
  await nextTick()
  void camera.value?.scan()
}

function typeInstead() {
  screen.value = 'type'
  matches.value = []
}
</script>

<template>
  <WalletScanResult
    v-if="outcome"
    :outcome="outcome"
    fill
  >
    <WalletScanAction
      :label="t('app.wallet.scan.next')"
      icon="i-lucide-scan-line"
      data-scan-next
      @click="next"
    />
  </WalletScanResult>

  <template v-else-if="screen === 'camera'">
    <WalletScanCamera
      ref="camera"
      :paused="busy"
      @detect="scan"
    />
    <WalletScanAction
      secondary
      :label="t('app.wallet.scan.typeInstead')"
      icon="i-lucide-keyboard"
      data-scan-type
      @click="typeInstead"
    />
  </template>

  <template v-else>
    <form
      class="flex flex-col gap-4"
      @submit.prevent="scan(manual, true)"
    >
      <label
        for="scan-manual"
        class="text-2xl font-bold text-highlighted"
      >
        {{ typeLabel }}
      </label>
      <UInput
        id="scan-manual"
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
      @pick="pick"
    />

    <WalletScanAction
      secondary
      :label="t('app.wallet.scan.useCamera')"
      icon="i-lucide-camera"
      @click="screen = 'camera'"
    />
  </template>
</template>
