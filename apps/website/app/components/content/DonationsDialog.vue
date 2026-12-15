<script setup lang="ts">
const t = useModuleT('donations.public')
const route = useRoute()
const router = useRouter()

const open = computed(() => route.query.donations === '1')

function close(next: boolean) {
  if (next) return
  const query = { ...route.query }
  delete query.donations
  return router.replace({ query, hash: route.hash })
}
</script>

<template>
  <UModal
    :open="open"
    :title="t('title', 'Donations by Frigear')"
    :ui="{ content: 'sm:max-w-2xl' }"
    @update:open="close"
  >
    <template #body>
      <DonationRecipients show-summary />
    </template>
  </UModal>
</template>
