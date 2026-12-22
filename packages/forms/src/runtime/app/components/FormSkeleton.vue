<script setup lang="ts">
defineOptions({ name: 'FormSkeleton' })
// Stands in for a form while its definition loads.
</script>

<template>
  <div
    class="space-y-4"
    aria-busy="true"
  >
    <USkeleton class="h-10 w-full" />
    <USkeleton class="h-10 w-full" />
    <USkeleton class="h-24 w-full" />
    <USkeleton class="h-10 w-32" />
  </div>
</template>
