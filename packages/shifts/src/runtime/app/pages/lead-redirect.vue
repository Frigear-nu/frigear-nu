<script setup lang="ts">
import { navigateTo, useRoute, useShiftsLinks } from '#imports'

defineOptions({ name: 'ShiftsLeadRedirectPage' })

// The old address of a team lead's page (`/shifts/lead/:teamId`), kept when the page moved below the crew home in the
// signed-in hub: links in emails already sent and bookmarks send on to it.
const route = useRoute()
await navigateTo(useShiftsLinks().lead(String(route.params.teamId ?? '')), { redirectCode: 301, replace: true })
</script>

<template>
  <div />
</template>
