<script setup lang="ts">
defineI18nRoute({
  paths: { da: '/kandidater/[year]', en: '/applicants/[year]' },
})
</script>

<template>
  <AssemblyApplicationList kind="applicants" />
</template>
