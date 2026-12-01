<script setup lang="ts">
import { renderMarkdown } from '@frigear-nu/ui/markdown'
import { filledLocales } from '@frigear-nu/ui/translated'
import ProjectContentModal from './ProjectContentModal.vue'
import type { StaffProject } from '../utils/admin-team'
import { computed, resolveComponent, useModuleT, useOverlay, useTeamsTranslate } from '#imports'

// The project page's body on the staff project page: a short preview in the staff member's language and the languages
// it is written in. "Edit page" opens the editor in a wide modal (`ProjectContentModal`).
const props = defineProps<{ project: StaffProject }>()
const emit = defineEmits<{ saved: [project: StaffProject] }>()

const t = useModuleT('teams')
const tr = useTeamsTranslate()
const overlay = useOverlay()

const content = computed(() => tr(props.project.content))
const languages = computed(() => {
  const value = props.project.content
  if (!value) return []
  return typeof value === 'string' ? [] : filledLocales(value).map(code => code.toUpperCase())
})

// Same renderer as the public page: `<MDC>` with the app's content components, or the plain renderer without it.
const MdcComponent = resolveComponent('MDC')
const hasMdc = typeof MdcComponent !== 'string'
const contentHtml = computed(() => (hasMdc || !content.value ? '' : renderMarkdown(content.value)))

async function edit() {
  const saved = await overlay.create(ProjectContentModal, { destroyOnClose: true, props: { project: props.project } }).open() as StaffProject | false
  if (saved) emit('saved', saved)
}
</script>

<template>
  <SectionCard
    :title="t('projects.admin.content', 'Page')"
    :description="t('projects.admin.contentSummary', 'The body of the public project page, under the name and description.')"
    icon="i-lucide-file-text"
  >
    <template #actions>
      <UBadge
        v-for="code in languages"
        :key="code"
        color="neutral"
        variant="subtle"
        size="sm"
        :label="code"
      />
      <TooltipButton
        v-if="content.trim()"
        size="sm"
        icon="i-lucide-pencil"
        :label="t('projects.admin.contentEdit', 'Edit page')"
        :tooltip="t('projects.admin.contentEditHint', 'Open the page editor with headings, images and components')"
        @click="edit"
      />
    </template>
    <div
      v-if="content.trim()"
      class="relative max-h-80 overflow-hidden"
    >
      <!-- eslint-disable vue/no-v-html -- renderMarkdown escapes all input -->
      <div class="prose prose-sm dark:prose-invert max-w-none">
        <component
          :is="MdcComponent"
          v-if="hasMdc"
          :value="content"
        />
        <div
          v-else
          v-html="contentHtml"
        />
      </div>
      <!-- eslint-enable vue/no-v-html -->
      <div class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-default to-transparent" />
    </div>
    <UEmpty
      v-else
      icon="i-lucide-file-text"
      variant="naked"
      :title="t('projects.admin.contentEmpty', 'No page yet')"
      :description="t('projects.admin.contentEmptyDescription', 'Write what the project is about, with images and components. Visitors see it under the name and description.')"
      :actions="[{ label: t('projects.admin.contentWrite', 'Write page'), icon: 'i-lucide-pencil', onClick: edit }]"
    />
  </SectionCard>
</template>
