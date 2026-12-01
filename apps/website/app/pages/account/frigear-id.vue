<script setup lang="ts">
// The signed-in user's own Frigear ID: the rotating code staff scan (the mobile app's Wallet shows the same one).
// Listed in the account navigation by `modules/frigear-id.ts`; heading and title come from that menu item.
definePageMeta({ authorize: 'frigear-id:read' })

const t = useModuleT('account.frigearId')
const { user } = useUserSession()
</script>

<template>
  <div class="flex flex-col gap-4">
    <AccountHeader />

    <SectionCard
      :title="t('page.codeTitle', 'Your code')"
      :description="t('page.codeDescription', 'Staff scan this code at the door and at wristband stations to find you and pair your wristband. It renews every minute, so a screenshot stops working.')"
      icon="i-lucide-qr-code"
    >
      <FrigearIdCode />
    </SectionCard>

    <SectionCard
      v-if="user"
      :title="t('page.numberTitle', 'Your Frigear ID number')"
      :description="t('page.numberDescription', 'Staff can also type this number to find you, if the code cannot be scanned.')"
      icon="i-lucide-hash"
    >
      <code class="text-highlighted text-2xl font-semibold">{{ user.id }}</code>
    </SectionCard>
  </div>
</template>
