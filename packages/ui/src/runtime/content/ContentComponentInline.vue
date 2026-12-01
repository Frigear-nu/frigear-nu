<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { translate } from '../translated'
import type { MdcInlineSource } from './syntax'
import ContentComponentFields from './ContentComponentFields.vue'
import { computed, useContentComponents, useTranslatedLocale, useUiT } from '#imports'

// An inline component (`:name[label]{attrs}`) in `ContentEditor`: a chip that opens its form in a popover.
const props = defineProps(nodeViewProps)

const t = useUiT('contentEditor')
const locale = useTranslatedLocale()
const { find } = useContentComponents()

const source = computed(() => props.node.attrs as MdcInlineSource)
const component = computed(() => find(source.value.name))
const label = computed(() => translate(component.value?.label, locale.value) || source.value.name)

const attrs = computed({
  get: () => source.value.attrs ?? '',
  // Without a label the braces stay, even empty: a bare `:name` would be plain text.
  set: (value: string) => props.updateAttributes({ attrs: value.startsWith('{') ? value : (source.value.label ? '' : '{}') }),
})
// The `[label]` text without its brackets.
const labelText = computed({
  get: () => (source.value.label ?? '').replace(/^\[|\]$/g, ''),
  set: (value: string) => props.updateAttributes({ label: value ? `[${value}]` : '', attrs: value || source.value.attrs ? source.value.attrs : '{}' }),
})
</script>

<template>
  <NodeViewWrapper
    as="span"
    class="not-prose inline-block align-middle"
  >
    <UPopover :disabled="!props.editor.isEditable">
      <span
        :class="[
          'inline-flex cursor-pointer items-center gap-1 rounded border bg-elevated px-1.5 py-0.5 text-xs',
          props.selected ? 'border-primary' : 'border-default',
        ]"
      >
        <UIcon
          :name="component?.icon || 'i-lucide-puzzle'"
          class="text-primary size-3.5"
        />
        <span class="text-highlighted font-medium">{{ label }}</span>
        <span
          v-if="labelText"
          class="text-muted max-w-40 truncate"
        >{{ labelText }}</span>
      </span>
      <template #content>
        <div class="flex w-80 flex-col gap-3 p-3">
          <UFormField
            :label="t('inlineLabel', 'Text')"
            size="sm"
          >
            <UInput
              v-model="labelText"
              class="w-full"
            />
          </UFormField>
          <ContentComponentFields
            v-model="attrs"
            :component="component"
          />
          <TooltipButton
            size="xs"
            color="error"
            variant="outline"
            icon="i-lucide-trash-2"
            :label="t('remove', 'Remove component')"
            :tooltip="t('removeHint', 'Take the component and its content out of the page')"
            class="self-start"
            @click="props.deleteNode()"
          />
        </div>
      </template>
    </UPopover>
  </NodeViewWrapper>
</template>
