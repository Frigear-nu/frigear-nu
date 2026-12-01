<script lang="ts" setup>
// This file overrides the base layer component with the same name.
const { loggedIn } = useUserSession()
const { login: loginPath } = useAuthPages()
const t = useModuleT('auth')
const tId = useModuleT('account.frigearId')
const { localize } = useLocaleLink()
const { can } = useAuthorization()

// A shortcut to the Frigear ID page (`modules/frigear-id.ts`), icon only so it fits next to the account menu on phones.
const showFrigearId = computed(() => loggedIn.value && can('frigear-id:read'))
</script>

<template>
  <TooltipButton
    v-if="showFrigearId"
    :to="localize('/account/frigear-id')"
    icon="i-lucide-qr-code"
    color="neutral"
    variant="ghost"
    :tooltip="tId('header.tooltip', 'Show your Frigear ID')"
  />
  <AccountMenu v-if="loggedIn" />
  <UButton
    v-else
    :to="localize(loginPath)"
    icon="i-lucide-log-in"
    :label="t('signIn', 'Sign in')"
  />
</template>
