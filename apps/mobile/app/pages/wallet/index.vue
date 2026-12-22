<script setup lang="ts">
// The Wallet tab: the user's Frigear ID (a QR code that renews itself), event tickets and festival wristbands (with
// "Add wristband" while an operation they take part in has none of theirs), and for crew and staff the
// scanner (Frigear IDs, tickets at the door, shift passes), shown when they may use at least one of its modes. The
// navbar's large title is the tab's label.
const { t } = useI18n()
const localePath = useLocalePath()
// What the user may do decides the Scan button. Loaded at the start of the app, so it is usually known here.
void useAuthorization().ensure()
const { canScan } = useScanModes()

// Kept alive between tab switches: the tickets load again on the way back (the Frigear ID renews on its own).
onTabEnter(() => refreshNuxtData(['wallet-tickets', 'wallet-wristbands', 'wallet-wristband-register']))
</script>

<template>
  <div class="flex flex-col gap-4">
    <UButton
      v-if="canScan"
      :to="localePath('/wallet/scan')"
      :label="t('app.wallet.scan.open')"
      icon="i-lucide-scan-line"
      size="xl"
      block
      data-wallet-scan
    />
    <WalletFrigearIdCard />
    <WalletTickets />
    <WalletWristbands />
  </div>
</template>
