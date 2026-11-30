<script setup lang="ts">
// One Shortcuts automation to build by hand: its numbered steps, then what to paste (the default slot).
defineProps<{ title: string, description: string, icon: string, steps: { title: string, text: string }[] }>()
</script>

<template>
  <UCard :ui="{ body: 'flex flex-col gap-4' }">
    <template #header>
      <div class="flex items-start gap-3">
        <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <UIcon
            :name="icon"
            class="size-5"
          />
        </div>
        <div>
          <h2 class="font-semibold">
            {{ title }}
          </h2>
          <p class="text-sm text-muted">
            {{ description }}
          </p>
        </div>
      </div>
    </template>
    <ol class="flex flex-col gap-3">
      <li
        v-for="(step, index) in steps"
        :key="step.title"
        class="flex gap-3"
      >
        <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-elevated text-xs font-semibold">
          {{ index + 1 }}
        </span>
        <div class="min-w-0">
          <p class="text-sm font-medium">
            {{ step.title }}
          </p>
          <p class="text-sm text-muted">
            {{ step.text }}
          </p>
        </div>
      </li>
    </ol>
    <slot />
  </UCard>
</template>
