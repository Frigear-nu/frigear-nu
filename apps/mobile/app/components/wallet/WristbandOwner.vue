<script setup lang="ts">
import { operationsApi } from '@frigear-nu/operations/api'
import type { OperationWristbandDto, OperationWristbandLookupDto, OperationWristbandStatus } from '@frigear-nu/operations/utils'
import type { ScanOutcome, ScanTone } from '~/composables/useScanCheck'

// "Whose band?" (`/wallet/scan/band-owner`): hold a wristband to the phone and see whose it is at the operation
// (`POST /api/admin/operations/:id/wristbands/lookup`), as a full-screen result: green for an active band (with Revoke,
// after a confirm), amber for a lost one, red for a revoked one, with who took a band out of use and when. A band nobody has is "Not assigned", with a button
// that pairs it at the wristband station (`/wallet/scan/wristband?operation=…&chip=…`). On a phone the reader opens
// straight away, and again after "Next wristband".
const props = defineProps<{ operationId: string }>()

const { t } = useI18n()
const localePath = useLocalePath()
const native = useNative()
const format = useFormat()
const nfc = useNfc()
const { isNative } = useCapacitor()

const nfcSupported = ref<boolean | null>(null)
const chipReader = useTemplateRef<{ read: () => Promise<void> }>('chipReader')
const tapped = ref<string | null>(null)
const holder = ref<OperationWristbandDto | null>(null)
const unassigned = ref<string | null>(null)
const outcome = ref<Omit<ScanOutcome, 'mode'> | null>(null)
const busy = ref(false)

async function readNow() {
  if (!isNative || !nfcSupported.value) return
  await nextTick()
  void chipReader.value?.read()
}

onMounted(async () => {
  nfcSupported.value = await nfc.isSupported()
  void readNow()
})

const holderName = computed(() => holder.value?.user?.name ?? holder.value?.user?.nickname ?? t('app.wallet.scan.id.noName'))
const statusTones: Record<OperationWristbandStatus, ScanTone> = { active: 'success', lost: 'warning', revoked: 'error' }

// Who marked the band lost, revoked it, replaced it or took it over, and when (none while active or when not recorded).
function revokedDetail(band: OperationWristbandDto) {
  if (band.status === 'active' || !band.revokedBy || !band.revokedAt) return []
  const by = band.revokedByUser
  const name = by?.name ?? by?.nickname ?? by?.email ?? `#${band.revokedBy}`
  return [{ label: t(`app.wallet.owner.revokedBy.${band.revokedReason ?? band.status}`), value: `${name} · ${format.dateTime(band.revokedAt)}` }]
}

const holderOutcome = computed<Omit<ScanOutcome, 'mode'> | null>(() => {
  const band = holder.value
  if (!band) return null
  return {
    tone: statusTones[band.status],
    title: t(`app.wallet.owner.status.${band.status}`),
    details: [
      { label: t('app.wallet.pairing.person'), value: holderName.value },
      { label: t('app.wallet.wristband.number'), value: band.number },
      { label: t('app.wallet.pairing.holder.source'), value: t(`app.wallet.pairing.holder.sources.${band.source}`) },
      ...revokedDetail(band),
    ],
  }
})

watch(tapped, (uid) => {
  if (uid) void lookup(uid)
})

async function lookup(uid: string) {
  if (busy.value) return
  busy.value = true
  outcome.value = null
  try {
    const { wristband } = await $fetch<OperationWristbandLookupDto>(operationsApi.admin.wristbandLookup(props.operationId), { method: 'POST', body: { nfcUid: uid } })
    if (wristband) {
      holder.value = wristband
      void native.haptic(statusTones[wristband.status])
    }
    else {
      unassigned.value = uid
      outcome.value = { tone: 'warning', title: t('app.wallet.pairing.lookup.unassigned'), description: t('app.wallet.pairing.lookup.unassignedHint') }
      void native.haptic('warning')
    }
  }
  catch (error) {
    outcome.value = { tone: 'error', title: t('app.wallet.pairing.lookup.failed'), description: errorMessage(error, '') || undefined }
    void native.haptic('error')
  }
  finally {
    tapped.value = null
    busy.value = false
  }
}

function next() {
  holder.value = null
  unassigned.value = null
  outcome.value = null
  void readNow()
}

async function revoke() {
  const band = holder.value
  if (!band || busy.value) return
  const confirmed = await native.confirm({
    title: t('app.wallet.pairing.holder.revokeTitle', { name: holderName.value }),
    description: t('app.wallet.pairing.holder.revokeDescription'),
    confirmLabel: t('app.wallet.pairing.holder.revoke'),
    destructive: true,
  })
  if (!confirmed) return
  busy.value = true
  try {
    await $fetch<OperationWristbandDto>(operationsApi.admin.wristbandRevoke(props.operationId, band.id), { method: 'POST', body: { status: 'revoked' } })
    outcome.value = { tone: 'success', title: t('app.wallet.pairing.holder.revoked'), details: [{ label: t('app.wallet.pairing.person'), value: holderName.value }] }
    holder.value = null
    void native.haptic('success')
  }
  catch (error) {
    outcome.value = { tone: 'error', title: t('app.wallet.pairing.holder.revokeFailed'), description: errorMessage(error, '') || undefined }
    holder.value = null
    void native.haptic('error')
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div
    class="flex flex-col gap-5"
    data-wristband-owner
  >
    <WalletScanResult
      v-if="holderOutcome"
      :outcome="holderOutcome"
      fill
      data-wristband-owner-holder
    >
      <WalletScanAction
        :label="t('app.wallet.pairing.holder.next')"
        icon="i-lucide-nfc"
        :disabled="busy"
        data-wristband-owner-next
        @click="next"
      />
      <WalletScanAction
        v-if="holder?.status === 'active'"
        secondary
        color="error"
        :label="t('app.wallet.pairing.holder.revoke')"
        :tooltip="t('app.wallet.pairing.holder.revokeTooltip')"
        icon="i-lucide-trash-2"
        :loading="busy"
        data-wristband-owner-revoke
        @click="revoke"
      />
    </WalletScanResult>

    <WalletScanResult
      v-else-if="outcome"
      :outcome="outcome"
      fill
    >
      <template v-if="unassigned">
        <WalletScanAction
          :label="t('app.wallet.owner.pair')"
          :tooltip="t('app.wallet.owner.pairTooltip')"
          icon="i-lucide-link"
          :to="localePath({ path: '/wallet/scan/wristband', query: { operation: operationId, chip: unassigned } })"
          data-wristband-owner-pair
        />
        <WalletScanAction
          secondary
          :label="t('app.wallet.pairing.holder.next')"
          icon="i-lucide-nfc"
          @click="next"
        />
      </template>
      <WalletScanAction
        v-else
        :label="t('app.wallet.pairing.holder.next')"
        icon="i-lucide-nfc"
        @click="next"
      />
    </WalletScanResult>

    <USkeleton
      v-else-if="nfcSupported === null"
      class="h-64 w-full"
    />

    <UEmpty
      v-else-if="!nfcSupported"
      icon="i-lucide-nfc"
      size="xl"
      :title="t('app.wallet.owner.noNfc')"
    />

    <template v-else>
      <div class="flex flex-col items-center gap-4 rounded-2xl bg-elevated p-6 text-center">
        <UIcon
          name="i-lucide-nfc"
          class="size-28 text-primary"
          :class="{ 'animate-pulse': busy }"
        />
        <p class="text-2xl font-bold text-highlighted">
          {{ t('app.wallet.owner.prompt') }}
        </p>
      </div>
      <WalletWristbandChip
        ref="chipReader"
        v-model="tapped"
        :label="t('app.wallet.pairing.readChip')"
        :disabled="busy"
        data-wristband-owner-tap
      />
    </template>
  </div>
</template>
