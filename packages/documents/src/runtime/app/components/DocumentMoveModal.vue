<script setup lang="ts">
import type { AdminDocumentDto } from '../../../types'
import { documentsApi } from '../../utils/api'
import { documentChain, documentSubtree } from '../../utils/tree'
import { $fetch, computed, ref, useAction, useDocumentsTranslate, useModuleT, useUiT } from '#imports'

defineOptions({ name: 'DocumentMoveModal' })

// Moves a folder or a file into another folder (or to the top level), opened by `useDocumentActions().move`. Closes
// with the saved document, or `false`. A folder cannot go inside itself, so its own subtree is not offered.
const props = defineProps<{ document: AdminDocumentDto, documents: AdminDocumentDto[] }>()
const emit = defineEmits<{ close: [saved: AdminDocumentDto | false] }>()

const t = useModuleT('documents')
const tr = useDocumentsTranslate()
const actions = useUiT('actions')
const { busy, run } = useAction()

const TOP = '__top__'
const target = ref<string>(props.document.parentId ?? TOP)

const byId = computed(() => new Map(props.documents.map(entry => [entry.id, entry])))
// Each folder with its path ("Crew / Bar"), outside the moved document's own subtree.
const items = computed(() => {
  const excluded = new Set(props.document.kind === 'folder' ? documentSubtree(props.documents, props.document.id) : [])
  const folders = props.documents
    .filter(entry => entry.kind === 'folder' && !excluded.has(entry.id))
    .map(entry => ({
      value: entry.id,
      label: (documentChain(entry, byId.value) ?? [entry]).reverse().map(node => tr(node.title)).join(' / '),
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
  return [{ value: TOP, label: t('move.topLevel', 'Top level') }, ...folders]
})

async function save() {
  const parentId = target.value === TOP ? null : target.value
  const name = tr(props.document.title)
  const saved = await run(
    () => $fetch<AdminDocumentDto>(documentsApi.admin.document(props.document.id), { method: 'PATCH', body: { parentId } }),
    { success: t('move.moved', 'Moved {name}', { name }), error: t('move.failed', 'Could not move {name}', { name }) },
  )
  if (saved) emit('close', saved)
}
</script>

<template>
  <UModal
    :title="t('move.title', 'Move {name}', { name: tr(document.title) })"
    :description="t('move.description', 'Pick the folder it goes in. Who can see it follows the new folder when it is the same as its folder.')"
    :ui="{ footer: 'justify-end gap-2' }"
  >
    <template #body>
      <UFormField
        name="parentId"
        :label="t('move.folder', 'Folder')"
      >
        <USelect
          v-model="target"
          :items="items"
          class="w-full"
        />
      </UFormField>
    </template>
    <template #footer>
      <UButton
        :label="actions('cancel', 'Cancel')"
        color="neutral"
        variant="outline"
        :disabled="busy"
        @click="emit('close', false)"
      />
      <TooltipButton
        :label="t('move.action', 'Move to folder')"
        :kbds="$attrs.open !== false ? ['meta', 'enter'] : undefined"
        shortcut-level="overlay"
        icon="i-lucide-folder-input"
        :loading="busy"
        @click="save"
      />
    </template>
  </UModal>
</template>
