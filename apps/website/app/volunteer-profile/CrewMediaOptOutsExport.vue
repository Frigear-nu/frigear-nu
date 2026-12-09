<script setup lang="ts">
import { volunteerProfileApi } from '#shared/volunteer-profile'

// The photo opt-out export in an operation's Crew tab toolbar (`crew.admin.actions`, `modules/volunteer-profile.ts`):
// a CSV of everyone taking part who opted out, with team names in the page's language. Shown with `crew:pii` only (the
// widget's `permission`); the route checks it again.
const props = defineProps<{ operation?: { id: string, slug?: string } }>()
const t = useModuleT('volunteerProfile.crew')
const { locale } = useI18n()

const href = computed(() => props.operation?.id
  ? `${volunteerProfileApi.mediaOptOuts(props.operation.id)}?locale=${encodeURIComponent(locale.value)}`
  : undefined)
</script>

<template>
  <TooltipButton
    v-if="href"
    icon="i-lucide-camera-off"
    size="sm"
    color="neutral"
    variant="outline"
    :to="href"
    external
    download
    :label="t('export', 'Export photo opt-outs')"
    :tooltip="t('exportHelp', 'A spreadsheet of everyone taking part who does not want to be photographed or tagged.')"
    data-crew-export-media
  />
</template>
