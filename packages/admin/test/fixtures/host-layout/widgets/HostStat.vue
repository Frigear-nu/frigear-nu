<script setup lang="ts">
defineProps<{ framed?: boolean }>()
</script>

<template>
  <p>host-stat-widget framed={{ framed ? 'yes' : 'no' }}</p>
</template>
