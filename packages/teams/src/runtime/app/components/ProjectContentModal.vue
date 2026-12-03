<script setup lang="ts">
import type { Translated } from '@frigear-nu/ui/translated'
import { filledLocales } from '@frigear-nu/ui/translated'
import type { ContentEditorUploadResult } from '@frigear-nu/ui/types'
import type { StaffProject } from '../utils/admin-team'
import { teamsApi } from '../../utils/api'
import type { ProjectContentImageDto } from '../../../types'
import { $fetch, computed, errorMessage, ref, useAction, useConfirmDialog, useModuleT, useRuntimeConfig, useTeamsTranslate, useTranslatedFallbackLocale, useTranslatedLocale, useTranslatedLocales } from '#imports'

defineOptions({ name: 'ProjectContentModal' })

// The project page's body in a wide modal (full screen on phones), opened with `useOverlay()` from
// `ProjectContentSection`: a `ContentEditor` per language, saved together. It closes with the saved project, or `false`
// when closed without saving (after confirming when there are unsaved changes). A body written as one text for every
// language opens as the default language's text, which visitors of the other languages see until they get their own.
const props = defineProps<{ project: StaffProject }>()
const emit = defineEmits<{ close: [saved: StaffProject | false] }>()

const t = useModuleT('teams')
const tr = useTeamsTranslate()
const confirm = useConfirmDialog()
const { busy, run } = useAction()
const config = useRuntimeConfig().public.teams as { imageUpload?: boolean, maxImageBytes?: number } | undefined
const current = useTranslatedLocale()
const available = useTranslatedLocales()
const fallback = useTranslatedFallbackLocale()

const toDraft = (value: Translated | null | undefined): Record<string, string> =>
  !value ? {} : typeof value === 'string' ? { [fallback.value]: value } : { ...value }
const filled = (draft: Record<string, string>) => Object.fromEntries(Object.entries(draft).filter(([, text]) => text.trim()))

const draft = ref<Record<string, string>>(toDraft(props.project.content))
const locale = ref(available.value.includes(current.value) ? current.value : (available.value[0] ?? 'en'))
const locales = computed(() => [...new Set([...available.value, ...filledLocales(draft.value)])])
const tabs = computed(() => locales.value.map(code => ({
  label: code.toUpperCase(),
  value: code,
  icon: draft.value[code]?.trim() ? 'i-lucide-check' : undefined,
})))

const text = computed({
  get: () => draft.value[locale.value] ?? '',
  set: (value: string) => {
    draft.value = { ...draft.value, [locale.value]: value }
  },
})

const dirty = computed(() => JSON.stringify(filled(draft.value)) !== JSON.stringify(filled(toDraft(props.project.content))))
const uploading = ref(false)

// Images go to the project (`teams.imageUpload`), served from a public URL; without it, images are added by URL.
async function uploadImage(file: File): Promise<ContentEditorUploadResult> {
  const body = new FormData()
  body.append('file', file)
  try {
    const saved = await $fetch<ProjectContentImageDto>(teamsApi.admin.projectContentImages(props.project.id), { method: 'POST', body })
    return { src: saved.url }
  }
  catch (error) {
    throw new Error(errorMessage(error, t('projects.admin.contentUploadFailed', 'The image could not be uploaded.')), { cause: error })
  }
}
const upload = config?.imageUpload ? uploadImage : undefined

async function save() {
  const content = filled(draft.value)
  const saved = await run(
    () => $fetch<StaffProject>(teamsApi.admin.project(props.project.id), { method: 'PATCH', body: { content: Object.keys(content).length ? content : null } }),
    { success: t('projects.admin.contentSaved', 'Saved the page of {name}', { name: tr(props.project.name) }), error: t('projects.admin.contentSaveFailed', 'Could not save the page') },
  )
  if (saved) emit('close', saved)
}

// Escape, the backdrop and the close button all land here, so unsaved text is never lost without asking.
async function requestClose() {
  if (busy.value) return
  if (dirty.value) {
    const confirmed = await confirm({
      title: t('projects.admin.contentDiscardTitle', 'Discard your changes?'),
      description: t('projects.admin.contentDiscardDescription', 'The changes to the page of {name} have not been saved.', { name: tr(props.project.name) }),
      confirmText: t('projects.admin.contentDiscard', 'Discard changes'),
      destructive: true,
    })
    if (!confirmed) return
  }
  emit('close', false)
}
</script>

<template>
  <UModal
    :title="t('projects.admin.contentEditTitle', 'Page of {name}', { name: tr(project.name) })"
    :description="t('projects.admin.contentDescription', 'The body of the public project page, under the name and description. Type / for headings, lists, images and components.')"
    :dismissible="false"
    :close="false"
    :ui="{
      content: 'w-full max-w-none h-dvh max-h-dvh rounded-none sm:w-[calc(100vw-4rem)] sm:max-w-6xl sm:h-[calc(100dvh-4rem)] sm:rounded-lg',
      body: 'flex-1 overflow-y-auto',
      footer: 'justify-end gap-2',
    }"
    @close:prevent="requestClose"
  >
    <template #actions>
      <UButton
        color="neutral"
        variant="ghost"
        icon="i-lucide-x"
        :aria-label="t('projects.admin.contentClose', 'Close the editor')"
        @click="requestClose"
      />
    </template>
    <template #body>
      <div class="mx-auto flex w-full max-w-4xl flex-col gap-3">
        <UTabs
          v-if="tabs.length > 1"
          v-model="locale"
          :items="tabs"
          :content="false"
          size="xs"
          variant="link"
          class="w-full"
        />
        <ContentEditor
          :key="locale"
          v-model="text"
          v-model:uploading="uploading"
          :upload="upload"
          :image-types="['image/png', 'image/jpeg', 'image/webp']"
          :max-image-size="config?.maxImageBytes || undefined"
          :placeholder="t('projects.admin.contentPlaceholder', 'Tell visitors about the project. Type / for blocks and components…')"
        />
      </div>
    </template>
    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        :disabled="busy"
        :label="t('projects.admin.contentCancel', 'Cancel')"
        @click="requestClose"
      />
      <TooltipButton
        icon="i-lucide-save"
        :kbds="$attrs.open !== false ? ['meta', 'enter'] : undefined"
        shortcut-level="overlay"
        :loading="busy"
        :disabled="!dirty || uploading"
        :label="t('projects.admin.contentSave', 'Save page')"
        :tooltip="uploading ? t('projects.admin.contentSaveUploading', 'Wait until the images are uploaded') : t('projects.admin.contentSaveHint', 'Save the page in every language you changed')"
        @click="save"
      />
    </template>
  </UModal>
</template>
