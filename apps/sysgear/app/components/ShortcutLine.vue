<script setup lang="ts">
import type { ShortcutToken, ShortcutTone } from './ShortcutGuide.vue'

// One line of a Shortcuts block: text with `{name}` markers drawn as the editor's blue variable pills.
const props = defineProps<{ text: string, tokens?: Record<string, string | ShortcutToken>, tones: Record<ShortcutTone, string> }>()

const parts = computed(() => props.text.split(/(\{\w+\})/).filter(Boolean).map((part): { text?: string, token?: ShortcutToken } => {
  const name = /^\{(\w+)\}$/.exec(part)?.[1]
  const token = name ? props.tokens?.[name] : undefined
  if (!token) return { text: part }
  return { token: typeof token === 'string' ? { label: token } : token }
}))
</script>

<template>
  <span>
    <template
      v-for="(part, index) in parts"
      :key="index"
    >
      <span
        v-if="part.token"
        class="mx-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-info/15 px-1.5 align-middle leading-6 text-info"
      ><span
        v-if="part.token.icon && part.token.tone"
        class="flex size-4 items-center justify-center rounded"
        :class="tones[part.token.tone]"
      ><UIcon
        :name="part.token.icon"
        class="size-3"
      /></span><UIcon
        v-else-if="part.token.icon"
        :name="part.token.icon"
        class="size-3.5"
      />{{ part.token.label }}</span>
      <template v-else>
        {{ part.text }}
      </template>
    </template>
  </span>
</template>
