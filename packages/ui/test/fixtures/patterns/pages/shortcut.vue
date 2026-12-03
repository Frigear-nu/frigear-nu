<script setup lang="ts">
defineOptions({ name: 'PatternsShortcutPage' })
</script>

<template>
  <div class="flex flex-col gap-4">
    <form
      id="shortcut-form"
      @submit.prevent
    >
      <input name="title">
    </form>
    <TooltipButton
      type="submit"
      form="shortcut-form"
      label="Save event"
      :kbds="['meta', 'enter']"
      data-testid="submit"
    />
    <TooltipButton
      label="Publish event"
      disabled
      :kbds="['meta', 'shift', 'enter']"
      data-testid="disabled"
    />
    <TooltipButton
      label="Archive event"
      :kbds="undefined"
      data-testid="unbound"
    />
  </div>
</template>
