<script setup lang="ts">
defineOptions({ name: 'HelpCenterMobilePage' })

// The Help tab of the mobile app (`@frigear-nu/mobile` installed, `helpCenter.settings.mobileTab` not `false`): the
// signed-in area's start page, with the search, the categories and the onboarding checklist with read state.
// The mobile layout pads the page: no padding here, or the content no longer lines up with the header.
</script>

<template>
  <HelpCenterHome area="signedIn" />
</template>
