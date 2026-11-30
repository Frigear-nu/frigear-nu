<script setup lang="ts">
defineOptions({ name: 'PatternsTooltipButtonPage' })
</script>

<template>
  <div class="flex flex-col gap-4">
    <TooltipButton
      icon="i-lucide-trash-2"
      color="error"
      tooltip="Delete this field from the form"
      data-testid="icon-only"
    />
    <TooltipButton
      icon="i-lucide-x"
      aria-label="Remove role"
      tooltip="Members keep their other roles"
      data-testid="own-label"
    />
    <TooltipButton
      label="Add wristband"
      tooltip="Register a wristband for this operation"
      data-testid="labelled"
    />
    <TooltipButton
      label="Revoke link"
      disabled
      :tooltip="{ text: 'The old link stops working at once', delayDuration: 0 }"
      data-testid="disabled"
    />
    <TooltipButton data-testid="slotted">
      Slot label
      <template #tooltip>
        Slot tooltip
      </template>
    </TooltipButton>
    <TooltipButton
      label="No tooltip"
      data-testid="plain"
    />
  </div>
</template>
