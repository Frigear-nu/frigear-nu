<script setup lang="ts">
import { donationsApi } from '#shared/donations'

const emit = defineEmits<{ close: [imported: boolean] }>()
const t = useModuleT('donationsAdmin')
const { busy, run } = useAction()
const toast = useToast()
const file = shallowRef<File>()
const template = 'recipientName,amountDkk,donatedOn,recipientUrl,recipientLogoUrl,operationId,note,public\r\n'
const templateUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(template)}`

function selectFile(event: Event) {
  file.value = (event.target as HTMLInputElement).files?.[0]
}

async function submit() {
  const selected = file.value
  if (!selected || busy.value) return
  const result = await run(async () => {
    if (selected.size > 500_000) throw new Error(t('fileTooLarge', 'Choose a CSV file under 500 KB.'))
    return $fetch<{ imported: number, skipped: number }>(donationsApi.import, {
      method: 'POST',
      body: { csv: await selected.text() },
    })
  }, { error: t('importError', 'Could not import donations') })
  if (!result) return
  toast.add({
    title: t('imported', 'Imported {imported} donations. Skipped {skipped} previously imported rows.', result),
    color: 'success',
    icon: 'i-lucide-check',
  })
  emit('close', true)
}
</script>

<template>
  <FormSlideover
    form-id="donation-import"
    :title="t('import', 'Import donations')"
    :submit-label="t('import', 'Import donations')"
    :loading="busy"
    :disabled="!file"
    @close="emit('close', false)"
  >
    <form
      id="donation-import"
      class="flex flex-col gap-4"
      @submit.prevent="submit"
    >
      <div>
        <p class="mb-2 text-sm text-muted">
          {{ t('importHint', 'Use the template and export as UTF-8 CSV. Enter dates as YYYY-MM-DD, amounts in DKK and public as true or false. Blank visibility keeps the donation hidden.') }}
        </p>
        <UButton
          :href="templateUrl"
          download="donations-template.csv"
          external
          icon="i-lucide-download"
          color="neutral"
          variant="outline"
          :label="t('template', 'Download CSV template')"
        />
      </div>
      <UFormField
        :label="t('csv', 'CSV file')"
        required
      >
        <UInput
          type="file"
          accept=".csv,text/csv"
          class="w-full"
          @change="selectFile"
        />
      </UFormField>
    </form>
  </FormSlideover>
</template>
