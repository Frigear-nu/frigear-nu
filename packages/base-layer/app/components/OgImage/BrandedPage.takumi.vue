<script setup lang="ts">
withDefaults(defineProps<{
  title: string
  section?: string
  logo?: string
  date?: string
  place?: string
  background?: string
  foreground?: string
  accent?: string
}>(), { background: '#ffffff', foreground: '#17202a', accent: '#475569' })
</script>

<template>
  <div
    :style="{ backgroundColor: background, color: foreground, borderLeft: '24px solid ' + accent }"
    class="flex h-full w-full flex-col justify-between p-16"
  >
    <div class="flex items-center justify-between">
      <span
        :style="{ color: accent }"
        class="text-4xl font-semibold"
      >{{ section }}</span>
      <img
        v-if="logo"
        :src="logo"
        alt=""
        width="160"
        height="88"
        class="object-contain"
      >
    </div>
    <div class="flex flex-col gap-6">
      <div class="text-7xl font-bold">
        {{ title }}
      </div>
      <div
        v-if="date || place"
        class="flex flex-col gap-2 text-4xl"
      >
        <span v-if="date">{{ date }}</span>
        <span v-if="place">{{ place }}</span>
      </div>
    </div>
  </div>
</template>
