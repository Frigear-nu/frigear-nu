<script setup lang="ts">
const t = useModuleT('donations.public')
const { localize } = useLocaleLink()
const format = useFormat()
const { data, status } = await usePublicDonations()
const total = computed(() => data.value?.reduce((sum, donation) => sum + donation.amountOre, 0) ?? 0)
const label = computed(() => status.value === 'success'
  ? t('totalLink', '{amount} donated to other organisations', { amount: format.money(total.value, 'DKK') })
  : t('detailsLink', 'See donations by Frigear'))
</script>

<template>
  <ULink
    :to="localize('/?donations=1')"
    class="text-primary underline-offset-4 hover:underline"
  >
    {{ label }}
  </ULink>
</template>
