<script setup lang="ts">
import { assemblyApplicationKind } from '#shared/assembly/applications'
import type { AssemblyPublicationDto } from '#shared/assembly/applications'

const props = defineProps<{ submissionId: string, formSlug: string }>()
const endpoint = computed(() => `/api/admin/assembly/${props.submissionId}` as const)
const eligible = computed(() => !!assemblyApplicationKind(props.formSlug))
const t = useModuleT('assembly')
const { busy, run } = useAction()
const requestFetch = useRequestFetch()
const { data, error, status, refresh } = await useAsyncData<AssemblyPublicationDto>(
  () => `assembly-publication:${props.submissionId}`,
  async () => eligible.value ? requestFetch(endpoint.value) : { year: null, suggestedYear: 0, hasDisclosure: false },
)
const year = ref<number>()
watch(data, (record) => {
  year.value = record?.year ?? record?.suggestedYear
}, { immediate: true })
const canPublish = computed(() => year.value !== undefined && Number.isInteger(year.value) && year.value >= 1900 && year.value <= 9999)

async function save(value: number | null) {
  await run(async () => {
    const saved = await $fetch(endpoint.value, { method: 'PUT', body: { year: value } })
    if (data.value) data.value = { ...data.value, year: saved.year }
  }, {
    success: value === null ? t('hiddenToast', 'Application hidden from members') : t('publishedToast', 'Application shown to members'),
    error: t('saveError', 'Publication could not be updated'),
  })
}
</script>

<template>
  <SectionCard
    v-if="eligible"
    :title="t('publication', 'General assembly publication')"
    :loading="status === 'pending'"
  >
    <UEmpty
      v-if="error"
      icon="i-lucide-circle-alert"
      :title="t('publicationLoadError', 'Publication status could not be loaded')"
      :actions="[{ label: t('retry', 'Try again'), onClick: () => refresh() }]"
    />
    <template v-else-if="data">
      <UAlert
        v-if="!data.hasDisclosure"
        class="mb-4"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="t('legacyDisclosure', 'This form version did not tell applicants their application could be shown to members. Verify permission to share it before publishing.')"
      />
      <p class="mb-4 text-sm text-muted">
        {{ data.year === null ? t('hidden', 'Hidden from members') : t('published', 'Shown to members for {year}', { year: data.year }) }}
      </p>
      <form
        class="divide-y divide-default"
        @submit.prevent="canPublish && !busy && year !== undefined && save(year)"
      >
        <FormRow
          :label="t('year', 'Assembly year')"
          :description="t('yearHint', 'Choose the year of the general assembly that will consider this application.')"
        >
          <UInputNumber
            v-model="year"
            :min="1900"
            :max="9999"
            :format-options="{ useGrouping: false }"
          />
        </FormRow>
        <div class="flex flex-wrap gap-2 pt-4">
          <TooltipButton
            v-if="data.year !== null"
            color="neutral"
            variant="outline"
            :disabled="busy"
            :label="t('hide', 'Hide application')"
            :tooltip="t('hideHint', 'Remove this application and its images from the member pages.')"
            @click="save(null)"
          />
          <TooltipButton
            type="submit"
            :loading="busy"
            :disabled="!canPublish || data.year === year"
            :kbds="['meta', 'enter']"
            :label="data.year === null ? t('publish', 'Show application to members') : t('update', 'Update assembly year')"
            :tooltip="t('publishHint', 'Show the application to members on the page for the selected year.')"
          />
        </div>
      </form>
    </template>
  </SectionCard>
</template>
