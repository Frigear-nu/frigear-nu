<script lang="ts" setup>
// This file overrides the base layer component with the same name. It sits before the language select and the account
// menu: a link to where signed-in users work, ahead of the utility controls.
const { loggedIn } = useUserSession()
const t = useModuleT('dashboard')
const { localize, isActive } = useLocaleLink()

// The dashboard hub is a link in the header rather than only an entry in the account menu (which keeps the account
// settings and the admin). Icon only on narrow screens.
const hub = useRuntimeConfig().public.dashboard?.pages?.home
const onHub = computed(() => !!hub && isActive(hub))
</script>

<template>
  <UButton
    v-if="loggedIn && hub"
    :to="localize(hub)"
    icon="i-lucide-layout-dashboard"
    :label="t('menu.dashboard.label', 'Dashboard')"
    :color="onHub ? 'primary' : 'neutral'"
    :variant="onHub ? 'soft' : 'ghost'"
    :aria-current="onHub ? 'page' : undefined"
    :ui="{ label: 'hidden sm:inline' }"
  />
</template>
