<script setup lang="ts">
import { z } from 'zod'
import type { Grant } from '@frigear-nu/auth/grants'
import type { Translated } from '@frigear-nu/ui/translated'
import type { AdminDocumentDto, DocumentKind } from '../../../types'
import { documentsApi } from '../../utils/api'
import { DOCUMENT_ACCEPT } from '../../utils/file'
import { formatDocumentSize } from '../../utils/display'
import { $fetch, computed, reactive, useAction, useDocumentsTranslate, useModuleT, useRuntimeConfig, useTranslatedLocale, useUiT } from '#imports'

defineOptions({ name: 'DocumentFormSlideover' })

// Create and edit form of a folder or a file, opened with `useOverlay()` by `useDocumentActions()`: it closes with the
// saved document, or `false` when cancelled. A new file is uploaded with its fields in one request; editing a file can
// replace its stored file too. "Who can see it" is the document's own grant list, or "Same as the folder" (`null`).
const props = defineProps<{ kind: DocumentKind, parentId: string | null, document?: AdminDocumentDto, documents: AdminDocumentDto[] }>()
const emit = defineEmits<{ close: [saved: AdminDocumentDto | false] }>()

const t = useModuleT('documents')
const tr = useDocumentsTranslate()
const actions = useUiT('actions')
const locale = useTranslatedLocale()
const { busy, run } = useAction()
const maxFileBytes = useRuntimeConfig().public.documents?.maxFileBytes ?? 25 * 1024 * 1024

type State = { title: Translated | null, description: Translated | null, icon: string, grants: Grant[] | null, file: File | null }

const folder = computed(() => props.parentId ? props.documents.find(entry => entry.id === props.parentId) : undefined)
const isNewFile = computed(() => !props.document && props.kind === 'file')
const state = reactive<State>({
  title: props.document?.title ?? null,
  description: props.document?.description ?? null,
  icon: props.document?.icon ?? '',
  // A new document in a folder is the same as the folder; one at the top level starts for managers only.
  grants: props.document ? props.document.grants : (props.parentId ? null : []),
  file: null,
})

const isEmptyText = (value: Translated | null | undefined) => !value || (typeof value === 'string' ? !value.trim() : !Object.values(value).some(text => text.trim()))

const schema = computed(() => z.object({
  title: z.custom<Translated | null>(value => !isEmptyText(value as Translated | null) || isNewFile.value, t('form.titleRequired', 'Give it a title.')),
  file: z.custom<File | null>(value => !isNewFile.value || value instanceof File, t('form.fileRequired', 'Choose a file to upload.'))
    .refine(value => !(value instanceof File) || value.size <= maxFileBytes, t('form.fileTooLarge', 'The file may be at most {size}.', { size: formatDocumentSize(maxFileBytes, locale.value) })),
}).passthrough())

// "Same as the folder" is a document without a list of its own (`grants: null`). Turning it off starts with the
// folder's list, which the document can then narrow. At the top level there is no folder to follow.
const inherit = computed({
  get: () => state.grants === null,
  set: (value: boolean) => {
    state.grants = value ? null : JSON.parse(JSON.stringify(folder.value?.effectiveGrants ?? [])) as Grant[]
  },
})

const title = computed(() => props.document
  ? props.kind === 'folder' ? t('form.editFolder', 'Edit folder') : t('form.editFile', 'Edit file')
  : props.kind === 'folder' ? t('form.createFolder', 'Add folder') : t('form.uploadFile', 'Upload document'))
const description = computed(() => folder.value
  ? t('form.inFolder', 'In {folder}', { folder: tr(folder.value.title) })
  : t('form.atTopLevel', 'At the top level'))
const submitLabel = computed(() => props.document
  ? props.kind === 'folder' ? t('form.saveFolder', 'Save folder') : t('form.saveFile', 'Save file')
  : props.kind === 'folder' ? t('form.createFolder', 'Add folder') : t('form.uploadFile', 'Upload document'))

function fields(data: State) {
  return {
    title: isEmptyText(data.title) ? undefined : data.title,
    description: isEmptyText(data.description) ? null : data.description,
    icon: data.icon.trim() || null,
    grants: data.grants,
  }
}

async function upload(url: string, method: 'POST' | 'PUT', file: File, meta?: Record<string, unknown>) {
  const body = new FormData()
  body.append('file', file)
  if (meta) body.append('meta', JSON.stringify(meta))
  return $fetch<AdminDocumentDto>(url, { method, body })
}

// UForm validated `state` against the schema before calling this.
async function save() {
  const data = state
  const body = fields(state)
  const saved = await run(async () => {
    if (props.document) {
      const updated = await $fetch<AdminDocumentDto>(documentsApi.admin.document(props.document.id), { method: 'PATCH', body })
      return state.file ? upload(documentsApi.admin.file(props.document.id), 'PUT', state.file) : updated
    }
    if (props.kind === 'folder') {
      return $fetch<AdminDocumentDto>(documentsApi.admin.folders, { method: 'POST', body: { ...body, parentId: props.parentId } })
    }
    return upload(documentsApi.admin.files, 'POST', state.file!, { ...body, parentId: props.parentId })
  }, {
    success: props.document
      ? t('form.saved', 'Saved {name}', { name: tr(data.title) || props.document.filename || '' })
      : props.kind === 'folder'
        ? t('form.folderCreated', 'Added the folder {name}', { name: tr(data.title) })
        : t('form.uploaded', 'Uploaded {name}', { name: tr(data.title) || state.file?.name || '' }),
    error: props.document ? t('form.saveFailed', 'Could not save the changes') : t('form.createFailed', 'Could not add it'),
  })
  if (saved) emit('close', saved)
}
</script>

<template>
  <FormSlideover
    form-id="document-form"
    :title="title"
    :description="description"
    :submit-label="submitLabel"
    :loading="busy"
    @close="emit('close', false)"
  >
    <template #footer="{ cancel, open }">
      <UButton
        :label="actions('cancel', 'Cancel')"
        color="neutral"
        variant="outline"
        :disabled="busy"
        @click="cancel"
      />
      <TooltipButton
        type="submit"
        form="document-form"
        :label="submitLabel"
        :loading="busy"
        :kbds="open ? ['meta', 'enter'] : undefined"
        shortcut-level="overlay"
      />
    </template>
    <UForm
      id="document-form"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="save"
    >
      <UFormField
        v-if="kind === 'file'"
        name="file"
        :label="document ? t('form.replaceFile', 'Replace the file') : t('form.file', 'File')"
        :description="document
          ? t('form.replaceFileHelp', 'Now {name} ({size}). Choose a file to put in its place; the link stays the same.', { name: document.filename ?? '', size: formatDocumentSize(document.size, locale) })
          : t('form.fileHelp', 'A PDF, an image, an office document or a text file, at most {size}.', { size: formatDocumentSize(maxFileBytes, locale) })"
        :required="!document"
      >
        <UFileUpload
          v-model="state.file"
          :accept="DOCUMENT_ACCEPT"
          :label="t('form.fileDrop', 'Drop a file here')"
          class="min-h-28 w-full"
        />
      </UFormField>
      <UFormField
        name="title"
        :label="t('form.title', 'Title')"
        :description="isNewFile ? t('form.titleFromFile', 'Leave it empty to use the file name.') : undefined"
        :required="!isNewFile"
      >
        <TranslatedInput v-model="state.title" />
      </UFormField>
      <UFormField
        name="description"
        :label="t('form.description', 'Description')"
        :description="t('form.descriptionHelp', 'A line shown under the title.')"
      >
        <TranslatedInput
          v-model="state.description"
          multiline
          :preview="false"
          :rows="3"
        />
      </UFormField>
      <UFormField
        name="icon"
        :label="t('form.icon', 'Icon')"
        :description="t('form.iconHelp', 'Leave it empty for an icon by the kind of file.')"
      >
        <IconInput v-model="state.icon" />
      </UFormField>
      <UFormField
        name="grants"
        :label="t('form.grants', 'Who can see it')"
        :description="kind === 'folder' ? t('form.grantsFolderHelp', 'Everything in the folder is hidden from people who cannot see the folder.') : undefined"
      >
        <div class="flex w-full flex-col gap-4">
          <USwitch
            v-if="parentId"
            v-model="inherit"
            :label="t('form.grantsInherit', 'Same as the folder')"
            :description="t('form.grantsInheritHelp', 'Visible to the people who can see {folder}. Turn this off to narrow it further.', { folder: folder ? tr(folder.title) : '' })"
          />
          <GrantsEditor
            v-if="state.grants !== null"
            v-model="state.grants"
            :empty-text="t('form.grantsEmpty', 'Nobody yet: only people who manage documents see it.')"
          />
        </div>
      </UFormField>
    </UForm>
  </FormSlideover>
</template>
