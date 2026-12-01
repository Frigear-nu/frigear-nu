<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { translate } from '../translated'
import { writeMdcBlock } from './syntax'
import type { MdcBlockSource } from './syntax'
import ContentComponentFields from './ContentComponentFields.vue'
import { computed, ref, resolveComponent, useContentComponents, useTranslatedLocale, useUiT } from '#imports'

// The card of a block component in `ContentEditor`: its label and icon from the registry, a summary of its attributes
// and slot, and when opened the attribute form, the slot content as Markdown and a preview through `<MDC>`.
const props = defineProps(nodeViewProps)

const t = useUiT('contentEditor')
const locale = useTranslatedLocale()
const { find } = useContentComponents()

const source = computed(() => props.node.attrs as MdcBlockSource)
const component = computed(() => find(source.value.name))
const label = computed(() => translate(component.value?.label, locale.value) || source.value.name)
const description = computed(() => translate(component.value?.description, locale.value))
const editable = computed(() => props.editor.isEditable)

const open = ref(false)
const previewing = ref(false)
// `resolveComponent` returns the bare name when the app has no MDC: no preview then.
const MdcComponent = resolveComponent('MDC')
const canPreview = typeof MdcComponent !== 'string'

const update = (patch: Partial<MdcBlockSource>) => props.updateAttributes(patch)

const rest = computed({
  get: () => source.value.rest ?? '',
  set: value => update({ rest: value }),
})

// The slot as the textarea shows it: without the newline that ends its last line.
const slotText = computed({
  get: () => (source.value.body ?? '').replace(/\n$/, ''),
  set: (value: string) => update({ body: value ? `${value.replace(/\n$/, '')}\n` : '' }),
})
const hasSlot = computed(() => component.value?.slot !== false || !!source.value.body)
const summary = computed(() => {
  const first = (source.value.body ?? '').split('\n').find(line => line.trim() && !/^[#-]/.test(line.trim()))
  return first?.trim() ?? ''
})

const nameDraft = ref(source.value.name)
function setName(value: string) {
  nameDraft.value = value
  if (/^[a-z][\w-]*$/i.test(value)) update({ name: value })
}

const markdown = computed(() => writeMdcBlock(source.value))
</script>

<template>
  <NodeViewWrapper
    class="not-prose my-3"
    data-drag-handle
  >
    <div
      :class="[
        'rounded-md border bg-default transition',
        props.selected ? 'border-primary ring-1 ring-primary' : 'border-default',
      ]"
    >
      <div class="flex items-center gap-2 px-3 py-2">
        <div class="bg-elevated flex size-8 shrink-0 items-center justify-center rounded-md">
          <UIcon
            :name="component?.icon || 'i-lucide-puzzle'"
            class="text-primary size-4"
          />
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class="text-highlighted truncate text-sm font-medium">{{ label }}</span>
            <UBadge
              v-if="!component"
              size="sm"
              color="neutral"
              variant="subtle"
              :label="t('unknown', 'Not in the list')"
            />
          </div>
          <div class="text-muted truncate font-mono text-xs">
            {{ source.fence }}{{ source.name }}{{ source.rest }}<template v-if="summary">
              · {{ summary }}
            </template>
          </div>
        </div>
        <div
          class="flex shrink-0 items-center gap-1"
          data-mdc-stop
        >
          <TooltipButton
            v-if="canPreview"
            size="xs"
            color="neutral"
            :variant="previewing ? 'soft' : 'ghost'"
            icon="i-lucide-eye"
            :aria-label="t('preview', 'Preview')"
            :tooltip="t('previewHint', 'Show the component as visitors see it')"
            @click="previewing = !previewing"
          />
          <TooltipButton
            v-if="editable"
            size="xs"
            color="neutral"
            :variant="open ? 'soft' : 'ghost'"
            icon="i-lucide-settings-2"
            :aria-label="t('edit', 'Edit component')"
            :tooltip="t('editHint', 'Change the component\'s settings and content')"
            @click="open = !open"
          />
          <TooltipButton
            v-if="editable"
            size="xs"
            color="error"
            variant="ghost"
            icon="i-lucide-trash-2"
            :aria-label="t('remove', 'Remove component')"
            :tooltip="t('removeHint', 'Take the component and its content out of the page')"
            @click="props.deleteNode()"
          />
        </div>
      </div>

      <div
        v-if="open && editable"
        class="flex flex-col gap-3 border-t border-default p-3"
        data-mdc-stop
      >
        <p
          v-if="description"
          class="text-muted text-sm"
        >
          {{ description }}
        </p>
        <UFormField
          v-if="!component"
          :label="t('name', 'Component name')"
          size="sm"
        >
          <UInput
            :model-value="nameDraft"
            class="w-full font-mono"
            @update:model-value="setName(String($event))"
          />
        </UFormField>
        <ContentComponentFields
          v-model="rest"
          :component="component"
        />
        <UFormField
          v-if="hasSlot"
          :label="t('slot', 'Content')"
          :description="t('slotHint', 'Markdown inside the component. Nested components use one more colon, e.g. :::name … :::')"
          size="sm"
        >
          <UTextarea
            v-model="slotText"
            :rows="4"
            autoresize
            class="w-full font-mono"
          />
        </UFormField>
      </div>

      <div
        v-if="previewing && canPreview"
        class="prose prose-sm dark:prose-invert max-w-none border-t border-default p-3"
      >
        <component
          :is="MdcComponent"
          :value="markdown"
        />
      </div>
    </div>
  </NodeViewWrapper>
</template>
