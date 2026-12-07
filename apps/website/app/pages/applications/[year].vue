<script setup lang="ts">
defineI18nRoute({
  paths: { da: '/ansogninger/[year]', en: '/applications/[year]' },
})
</script>

<template>
  <AssemblyApplicationList kind="applications" />
</template>
