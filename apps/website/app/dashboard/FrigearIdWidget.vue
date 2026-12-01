<script setup lang="ts">
// The dashboard hub's shortcut to the Frigear ID page (`website.frigear-id`, registered by `modules/frigear-id.ts`).
const t = useModuleT('account.frigearId')
const { localize } = useLocaleLink()
</script>

<template>
  <ActionCard
    :title="t('dashboard.title', 'Your Frigear ID')"
    :description="t('dashboard.description', 'Show the code staff scan at the door and at wristband stations.')"
    icon="i-lucide-qr-code"
    :action-label="t('dashboard.action', 'Show your Frigear ID')"
    :to="localize('/account/frigear-id')"
  />
</template>
