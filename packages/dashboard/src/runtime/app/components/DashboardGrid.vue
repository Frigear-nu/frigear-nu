<script setup lang="ts">
// The dashboard grid, sized by the width it gets rather than the screen (a container query), so it fits beside a side
// nav as well as full width: one column below 42rem, two from 42rem, four from 56rem. Items in a row share its height,
// and rows grow with their content. `<Dashboard>` places each item itself (`packDashboard`) and sets the row heights of the
// two- and four-column grid (`packRowTemplate`) through a stylesheet in the head (`dashboardLayoutCss`), or `rows` sets them: a row with
// an expanded item is at least 7rem tall, so an item `rows` tall is taller than its neighbours. With one column the
// items flow in order.
defineProps<{
  /** `grid-template-rows` of the two- and four-column grid. Without it every row is as tall as its content. */
  rows?: { 2?: string, 4?: string }
}>()
</script>

<template>
  <div class="@container">
    <div
      class="grid auto-rows-auto grid-cols-1 gap-4 @2xl:grid-cols-2 @2xl:[grid-template-rows:var(--rows2,none)] @4xl:grid-cols-4 @4xl:[grid-template-rows:var(--rows4,none)]"
      :style="rows ? { '--rows2': rows[2], '--rows4': rows[4] } : undefined"
      data-dashboard-grid
    >
      <slot />
    </div>
  </div>
</template>
