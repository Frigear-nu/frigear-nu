<script setup lang="ts">
// A full-width scanner button big enough for wet fingers and gloves: the one primary action of a scan screen (tall,
// very large text), or with `secondary` its one outlined alternative ("Type instead", "Start over"). Takes every
// `TooltipButton` prop and listener (`label`, `icon`, `tooltip`, `color`, `loading`, `disabled`, `type`, `to`, …).
defineOptions({ inheritAttrs: false })
defineProps<{ secondary?: boolean }>()
</script>

<template>
  <TooltipButton
    v-bind="$attrs"
    :color="($attrs.color as undefined) ?? (secondary ? 'neutral' : undefined)"
    :variant="($attrs.variant as undefined) ?? (secondary ? 'outline' : undefined)"
    size="xl"
    block
    :class="secondary ? 'min-h-16 justify-center text-xl font-semibold ring-2' : 'min-h-20 justify-center text-2xl font-bold'"
    :ui="{ leadingIcon: secondary ? 'size-7' : 'size-9' }"
  />
</template>
