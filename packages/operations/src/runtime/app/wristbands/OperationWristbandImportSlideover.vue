<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { operationsApi } from '../../utils/api'
import { OPERATION_WRISTBAND_IMPORT_ACTIONS, OPERATION_WRISTBAND_IMPORT_MAX_ROWS } from '../../utils/wristbands'
import type { OperationWristbandImportAction, OperationWristbandImportResult, OperationWristbandImportRow } from '../../../types'
import { $fetch, computed, emptyCell, h, ref, resolveComponent, tableUi, useErrorToast, useModuleT, useToast, watch } from '#imports'

defineOptions({ name: 'OperationWristbandImportSlideover' })

// Imports wristbands from a CSV (`useOperationWristbandActions().importCsv`): paste the text or upload a file, check it
// (a dry run that classifies every row), then "Import n wristbands" writes the rows that are clean. Closes with the
// number of bands written, or `false`.
const props = defineProps<{ operationId: string }>()
const emit = defineEmits<{ close: [applied: number | false] }>()

const t = useModuleT('operations')
const toast = useToast()
const showError = useErrorToast()
const busy = ref(false)

const csv = ref('')
const fileName = ref<string | null>(null)
const preview = ref<OperationWristbandImportResult | null>(null)
// A changed text needs a new check before it can be imported.
watch(csv, () => {
  preview.value = null
})

const ACTION_LABELS: Record<OperationWristbandImportAction, string> = {
  create: 'New',
  replace: 'Replaces',
  unchanged: 'Unchanged',
  unmatched: 'No match',
  ambiguous: 'Ambiguous',
  conflict: 'Conflict',
  invalid: 'Invalid',
}
const ACTION_COLORS = { create: 'success', replace: 'info', unchanged: 'neutral', unmatched: 'warning', ambiguous: 'warning', conflict: 'error', invalid: 'error' } as const
const REASON_LABELS: Record<string, string> = {
  number_taken: 'The number is another band\'s',
  nfc_taken: 'The NFC UID is another band\'s',
  duplicate_in_file: 'The file names this number, UID or person more than once',
  nfc_differs: 'The person\'s band has another NFC UID: edit it by hand',
  number_missing: 'No number',
  number_too_long: 'The number is too long',
  nfc_invalid: 'The NFC UID is not 8, 14 or 20 hex characters',
  user_id_invalid: 'The user id is not a number',
  identity_missing: 'No email, user id or other way to find the person',
  user_not_found: 'Nobody has this email, id or value',
  identity_shared: 'More than one person has this value',
}
const actionLabel = (action: OperationWristbandImportAction) => t(`wristbands.importActions.${action}`, ACTION_LABELS[action])
const reasonLabel = (reason: string) => t(`wristbands.importReasons.${reason}`, REASON_LABELS[reason] ?? reason)

const applicable = computed(() => (preview.value?.counts.create ?? 0) + (preview.value?.counts.replace ?? 0))
const summary = computed(() => OPERATION_WRISTBAND_IMPORT_ACTIONS
  .filter(action => (preview.value?.counts[action] ?? 0) > 0)
  .map(action => ({ action, count: preview.value!.counts[action] })))

const submitLabel = computed(() => preview.value
  ? t('wristbands.importCommit', 'Import {count} wristbands', { count: applicable.value })
  : t('wristbands.importCheck', 'Check wristbands'))

async function readFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  fileName.value = file.name
  csv.value = await file.text()
}

async function send(dryRun: boolean) {
  return await $fetch<OperationWristbandImportResult>(operationsApi.admin.wristbandImport(props.operationId), {
    method: 'POST',
    body: { csv: csv.value, dryRun },
  })
}

async function submit() {
  if (!csv.value.trim()) return
  busy.value = true
  try {
    if (!preview.value) {
      preview.value = await send(true)
      return
    }
    const result = await send(false)
    toast.add({
      title: t('wristbands.imported', 'Imported {count} wristbands', { count: result.applied }),
      color: 'success',
      icon: 'i-lucide-check',
    })
    emit('close', result.applied)
  }
  catch (e) {
    showError(e, t('wristbands.importFailed', 'The wristbands could not be imported'))
  }
  finally {
    busy.value = false
  }
}

const StatusBadge = resolveComponent('StatusBadge')
const TableIdentity = resolveComponent('TableIdentity')
const columns = computed<TableColumn<OperationWristbandImportRow>[]>(() => [
  { accessorKey: 'line', header: t('wristbands.line', 'Line'), cell: ({ row }) => h('span', { class: 'text-muted tabular-nums' }, String(row.original.line)) },
  {
    id: 'person',
    header: t('wristbands.person', 'Person'),
    cell: ({ row }) => row.original.userId
      ? h(TableIdentity, { title: row.original.name || `#${row.original.userId}`, description: row.original.email })
      : emptyCell(),
  },
  { accessorKey: 'number', header: t('wristbands.number', 'Wristband number'), cell: ({ row }) => h('span', { class: 'tabular-nums' }, row.original.number || '–') },
  {
    id: 'result',
    header: t('wristbands.importResult', 'Result'),
    cell: ({ row }) => h('div', { class: 'flex flex-col items-start gap-1' }, [
      h(StatusBadge, { status: row.original.action, label: actionLabel(row.original.action), colors: ACTION_COLORS }),
      row.original.reason ? h('span', { class: 'text-muted text-xs' }, reasonLabel(row.original.reason)) : undefined,
    ]),
  },
])
</script>

<template>
  <FormSlideover
    form-id="operation-wristband-import-form"
    :title="t('wristbands.importTitle', 'Import wristbands')"
    :description="t('wristbands.importDescription', 'One wristband per line. Check the file first: only new bands and replacements are imported.')"
    :submit-label="submitLabel"
    :loading="busy"
    :disabled="!csv.trim() || (!!preview && !applicable)"
    @close="emit('close', false)"
  >
    <form
      id="operation-wristband-import-form"
      class="flex flex-col gap-4"
      @submit.prevent="submit"
    >
      <UFormField
        name="csv"
        :label="t('wristbands.importCsv', 'CSV')"
        :description="t('wristbands.importCsvHelp', 'A header line with the columns email or userId (one is enough, or a column this site finds people by), number and, optionally, nfcUid. Comma, semicolon or tab separated; at most {max} rows.', { max: OPERATION_WRISTBAND_IMPORT_MAX_ROWS })"
      >
        <UTextarea
          v-model="csv"
          :rows="6"
          :placeholder="'email,number,nfcUid\nada@example.com,1001,04A22B1C'"
          class="w-full font-mono"
          data-wristband-import-csv
        />
      </UFormField>
      <div class="flex items-center gap-2">
        <TooltipButton
          as="label"
          icon="i-lucide-upload"
          color="neutral"
          variant="outline"
          size="sm"
          :tooltip="t('wristbands.importUploadHint', 'Fill the box from a file; nothing is imported until you check it')"
        >
          <!-- The default slot replaces `label`, so the text goes here next to the hidden input. -->
          {{ t('wristbands.importUpload', 'Upload CSV file') }}
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            class="sr-only"
            @change="readFile"
          >
        </TooltipButton>
        <span
          v-if="fileName"
          class="text-muted truncate text-sm"
        >{{ fileName }}</span>
      </div>

      <template v-if="preview">
        <div class="flex flex-wrap gap-2">
          <StatusBadge
            v-for="entry in summary"
            :key="entry.action"
            :status="entry.action"
            :colors="ACTION_COLORS"
            :label="`${actionLabel(entry.action)}: ${entry.count}`"
          />
        </div>
        <TableCard :title="t('wristbands.importPreview', 'Preview')">
          <UTable
            :data="preview.rows"
            :columns="columns"
            :ui="tableUi({ tr: '' })"
            class="max-h-96"
          >
            <template #empty>
              <UEmpty
                variant="naked"
                icon="i-lucide-file-x"
                :title="t('wristbands.importEmpty', 'The file has no rows')"
              />
            </template>
          </UTable>
        </TableCard>
      </template>
    </form>
  </FormSlideover>
</template>
