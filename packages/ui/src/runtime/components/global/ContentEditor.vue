<script setup lang="ts">
import type { EditorCustomHandlers, EditorSuggestionMenuItem, EditorToolbarItem } from '@nuxt/ui'
import type { Editor } from '@tiptap/vue-3'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import type { ContentEditorUploadResult } from '../../types'
import { translate } from '../../translated'
import { createContentComponentExtensions } from '../../content/extensions'
import { contentComponentSnippet } from '../../content/registry'
import type { ContentComponent } from '../../content/registry'
import ContentComponentBlock from '../../content/ContentComponentBlock.vue'
import ContentComponentInline from '../../content/ContentComponentInline.vue'
import { computed, ref, shallowRef, useContentComponents, useToast, useTranslatedLocale, useUiT } from '#imports'

type EditorView = Editor['view']

const props = withDefaults(defineProps<{
  placeholder?: string
  disabled?: boolean
  /**
   * Uploads an image (toolbar, `/` menu, paste and drop) and resolves with its URL. Without it images are added by URL
   * only.
   */
  upload?: (file: File) => Promise<ContentEditorUploadResult>
  /** The image types `upload` accepts (MIME types). */
  imageTypes?: string[]
  /** The largest image `upload` accepts, in bytes. Defaults to 5 MB. */
  maxImageSize?: number
}>(), {
  imageTypes: () => ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'],
  maxImageSize: 5 * 1024 * 1024,
})

/** The page as Markdown with MDC components. */
const model = defineModel<string>({ default: '' })
/** `true` while images are uploading: the Markdown then still points at local previews, so wait before saving. */
const uploading = defineModel<boolean>('uploading', { default: false })

const t = useUiT('contentEditor')
const locale = useTranslatedLocale()
const toast = useToast()
const { components } = useContentComponents()
const text = (value: Parameters<typeof translate>[0]) => translate(value, locale.value)

// Events inside a card's controls belong to the inputs, not to the editor (typing, selecting, clicking).
const stopEvent = ({ event }: { event: Event }) => event.target instanceof Element && !!event.target.closest('[data-mdc-stop]')
const extensions = createContentComponentExtensions({
  blockView: VueNodeViewRenderer(ContentComponentBlock, { stopEvent }),
  inlineView: VueNodeViewRenderer(ContentComponentInline),
})

const insertable = computed(() => components.value.filter(component => !component.hidden))

/** Inserts a registered component at the cursor, from its snippet. */
const insertComponent = (editor: Editor, name: string) => {
  const component = components.value.find(item => item.name === name)
  const snippet = component ? contentComponentSnippet(component) : `::${name}\n::`
  return editor.chain().focus().insertContent(snippet, { contentType: 'markdown' })
}

// The image popover (toolbar, `/` menu): a URL, or a file when `upload` is set.
const imageOpen = ref(false)
const imageUrl = ref('')
const imageAlt = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const editorRef = shallowRef<{ editor?: Editor } | null>(null)
const currentEditor = () => editorRef.value?.editor

const handlers: EditorCustomHandlers = {
  contentComponent: {
    canExecute: () => true,
    execute: (editor, cmd) => insertComponent(editor, String(cmd?.name ?? '')),
    isActive: () => false,
  },
  contentImage: {
    canExecute: () => true,
    execute: (editor) => {
      if (props.upload) fileInput.value?.click()
      else imageOpen.value = true
      return editor.chain().focus()
    },
    isActive: editor => editor.isActive('image'),
  },
}

const componentItems = computed(() => insertable.value.map((component: ContentComponent) => ({
  kind: 'contentComponent' as const,
  name: component.name,
  label: text(component.label) || component.name,
  description: text(component.description) || undefined,
  icon: component.icon || 'i-lucide-puzzle',
})))

const toolbarItems = computed(() => [
  [
    { kind: 'undo', icon: 'i-lucide-undo-2', tooltip: { text: t('undo', 'Undo') } },
    { kind: 'redo', icon: 'i-lucide-redo-2', tooltip: { text: t('redo', 'Redo') } },
  ],
  [
    {
      icon: 'i-lucide-heading',
      tooltip: { text: t('headings', 'Headings') },
      content: { align: 'start' },
      items: [
        { kind: 'paragraph', label: t('paragraph', 'Paragraph'), icon: 'i-lucide-type' },
        { kind: 'heading', level: 2, label: t('heading2', 'Heading'), icon: 'i-lucide-heading-2' },
        { kind: 'heading', level: 3, label: t('heading3', 'Subheading'), icon: 'i-lucide-heading-3' },
        { kind: 'heading', level: 4, label: t('heading4', 'Small heading'), icon: 'i-lucide-heading-4' },
      ],
    },
  ],
  [
    { kind: 'mark', mark: 'bold', icon: 'i-lucide-bold', tooltip: { text: t('bold', 'Bold') } },
    { kind: 'mark', mark: 'italic', icon: 'i-lucide-italic', tooltip: { text: t('italic', 'Italic') } },
    { kind: 'mark', mark: 'strike', icon: 'i-lucide-strikethrough', tooltip: { text: t('strike', 'Strikethrough') } },
    { kind: 'mark', mark: 'code', icon: 'i-lucide-code', tooltip: { text: t('code', 'Code') } },
    { slot: 'link', icon: 'i-lucide-link' },
  ],
  [
    { kind: 'bulletList', icon: 'i-lucide-list', tooltip: { text: t('bulletList', 'Bullet list') } },
    { kind: 'orderedList', icon: 'i-lucide-list-ordered', tooltip: { text: t('orderedList', 'Numbered list') } },
    { kind: 'blockquote', icon: 'i-lucide-text-quote', tooltip: { text: t('blockquote', 'Quote') } },
    { kind: 'codeBlock', icon: 'i-lucide-square-code', tooltip: { text: t('codeBlock', 'Code block') } },
    { kind: 'horizontalRule', icon: 'i-lucide-separator-horizontal', tooltip: { text: t('horizontalRule', 'Divider') } },
    { slot: 'image', icon: 'i-lucide-image' },
  ],
  ...(componentItems.value.length
    ? [[{
        icon: 'i-lucide-blocks',
        label: t('insertComponent', 'Insert component'),
        content: { align: 'end' },
        items: componentItems.value,
      }]]
    : []),
] as EditorToolbarItem[][])

const suggestionItems = computed(() => [
  [
    { type: 'label', label: t('text', 'Text') },
    { kind: 'paragraph', label: t('paragraph', 'Paragraph'), icon: 'i-lucide-type' },
    { kind: 'heading', level: 2, label: t('heading2', 'Heading'), icon: 'i-lucide-heading-2' },
    { kind: 'heading', level: 3, label: t('heading3', 'Subheading'), icon: 'i-lucide-heading-3' },
    { kind: 'bulletList', label: t('bulletList', 'Bullet list'), icon: 'i-lucide-list' },
    { kind: 'orderedList', label: t('orderedList', 'Numbered list'), icon: 'i-lucide-list-ordered' },
    { kind: 'blockquote', label: t('blockquote', 'Quote'), icon: 'i-lucide-text-quote' },
    { kind: 'codeBlock', label: t('codeBlock', 'Code block'), icon: 'i-lucide-square-code' },
  ],
  [
    { type: 'label', label: t('insert', 'Insert') },
    { kind: 'contentImage', label: props.upload ? t('uploadImage', 'Upload image') : t('image', 'Image'), icon: 'i-lucide-image' },
    { kind: 'horizontalRule', label: t('horizontalRule', 'Divider'), icon: 'i-lucide-separator-horizontal' },
  ],
  ...(componentItems.value.length
    ? [[{ type: 'label', label: t('components', 'Components') }, ...componentItems.value]]
    : []),
] as EditorSuggestionMenuItem[][])

// Links: a small popover instead of the browser's prompt.
const linkOpen = ref(false)
const linkHref = ref('')
function openLink(editor: Editor) {
  linkHref.value = (editor.getAttributes('link').href as string | undefined) ?? ''
}
function applyLink(editor: Editor) {
  const href = linkHref.value.trim()
  const chain = editor.chain().focus().extendMarkRange('link')
  if (href) chain.setLink({ href }).run()
  else chain.unsetLink().run()
  linkOpen.value = false
}

function applyImageUrl(editor: Editor) {
  const src = imageUrl.value.trim()
  if (src) editor.chain().focus().setImage({ src, alt: imageAlt.value.trim() || undefined }).run()
  imageUrl.value = ''
  imageAlt.value = ''
  imageOpen.value = false
}

// Uploads: checked first (type, size), shown at once from a local preview, swapped for the uploaded URL when done.
let pending = 0
const setPending = (delta: number) => {
  pending += delta
  uploading.value = pending > 0
}

function imageError(file: File): string | null {
  if (!props.imageTypes.includes(file.type)) return t('imageType', '{name} is not an image this page can show ({types}).', { name: file.name, types: props.imageTypes.map(type => type.replace(/^image\//, '').toUpperCase()).join(', ') })
  if (file.size > props.maxImageSize) return t('imageSize', '{name} is larger than {size} MB.', { name: file.name, size: Math.round(props.maxImageSize / 1024 / 1024) })
  return null
}

function replaceImage(view: EditorView, preview: string, attrs: { src: string, alt?: string } | null) {
  let found: number | null = null
  view.state.doc.descendants((node, position) => {
    if (found === null && node.type.name === 'image' && node.attrs.src === preview) found = position
    return found === null
  })
  if (found === null) return
  const node = view.state.doc.nodeAt(found)!
  const tr = attrs
    ? view.state.tr.setNodeMarkup(found, undefined, { ...node.attrs, src: attrs.src, alt: node.attrs.alt || attrs.alt || null })
    : view.state.tr.delete(found, found + node.nodeSize)
  view.dispatch(tr)
}

async function uploadImages(view: EditorView, files: File[], position?: number) {
  const upload = props.upload
  if (!upload) return
  const imageType = view.state.schema.nodes.image
  if (!imageType) return
  for (const file of files) {
    const error = imageError(file)
    if (error) {
      toast.add({ title: t('imageRejected', 'Image not added'), description: error, color: 'error', icon: 'i-lucide-image-off' })
      continue
    }
    const preview = URL.createObjectURL(file)
    const at = position ?? view.state.selection.from
    view.dispatch(view.state.tr.insert(Math.min(at, view.state.doc.content.size), imageType.create({ src: preview, alt: file.name.replace(/\.[^.]+$/, '') })))
    setPending(1)
    try {
      const result = await upload(file)
      replaceImage(view, preview, result)
    }
    catch (e) {
      replaceImage(view, preview, null)
      toast.add({ title: t('uploadFailed', 'Could not upload {name}', { name: file.name }), description: e instanceof Error ? e.message : undefined, color: 'error', icon: 'i-lucide-image-off' })
    }
    finally {
      URL.revokeObjectURL(preview)
      setPending(-1)
    }
  }
}

const imageFiles = (list: FileList | null | undefined) => Array.from(list ?? []).filter(file => file.type.startsWith('image/'))

const editorProps = computed(() => ({
  // ⌘↵ / Ctrl+Enter belongs to the surrounding form's submit shortcut (`kbds`), not a line break; Shift+Enter
  // still inserts one. Handling it here stops the editor's keymap, and the key still reaches the page shortcut.
  handleKeyDown: (_view: EditorView, event: KeyboardEvent) =>
    event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey,
  handlePaste: (view: EditorView, event: ClipboardEvent) => {
    const files = imageFiles(event.clipboardData?.files)
    if (!props.upload || !files.length) return false
    event.preventDefault()
    void uploadImages(view, files)
    return true
  },
  handleDrop: (view: EditorView, event: DragEvent, _slice: unknown, moved: boolean) => {
    const files = imageFiles(event.dataTransfer?.files)
    if (moved || !props.upload || !files.length) return false
    event.preventDefault()
    const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
    void uploadImages(view, files, position)
    return true
  },
}))

function onFilesPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  const view = currentEditor()?.view
  imageOpen.value = false
  if (view && files.length) void uploadImages(view, files)
}
</script>

<template>
  <div
    :class="[
      'flex w-full flex-col rounded-md border border-default bg-default',
      disabled && 'opacity-75',
    ]"
  >
    <UEditor
      ref="editorRef"
      v-slot="{ editor }"
      v-model="model"
      content-type="markdown"
      :extensions="extensions"
      :handlers="handlers"
      :editor-props="editorProps"
      :editable="!disabled"
      :placeholder="placeholder ?? t('placeholder', 'Write, or type / for blocks and components…')"
      class="flex w-full flex-col"
      :ui="{ base: 'min-h-64 px-4 py-3 sm:px-10' }"
    >
      <div class="sticky top-0 z-10 flex flex-wrap items-center gap-2 overflow-x-auto rounded-t-md border-b border-default bg-default px-2 py-1.5">
        <UEditorToolbar
          :editor="editor"
          :items="toolbarItems"
          class="min-w-0 flex-1"
        >
          <template #link>
            <UPopover
              v-model:open="linkOpen"
              :content="{ align: 'start' }"
              @update:open="$event && openLink(editor)"
            >
              <UTooltip :text="t('link', 'Link')">
                <UButton
                  icon="i-lucide-link"
                  color="neutral"
                  :variant="editor.isActive('link') ? 'soft' : 'ghost'"
                  size="sm"
                  :aria-label="t('link', 'Link')"
                />
              </UTooltip>
              <template #content>
                <form
                  class="flex w-72 gap-1 p-2"
                  @submit.prevent="applyLink(editor)"
                >
                  <UInput
                    v-model="linkHref"
                    autofocus
                    placeholder="https://"
                    class="min-w-0 flex-1"
                  />
                  <UButton
                    type="submit"
                    icon="i-lucide-check"
                    :aria-label="t('applyLink', 'Set link')"
                  />
                </form>
              </template>
            </UPopover>
          </template>
          <template #image>
            <UPopover
              v-model:open="imageOpen"
              :content="{ align: 'start' }"
            >
              <UTooltip :text="t('image', 'Image')">
                <UButton
                  icon="i-lucide-image"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  :aria-label="t('image', 'Image')"
                />
              </UTooltip>
              <template #content>
                <div class="flex w-80 flex-col gap-2 p-3">
                  <template v-if="upload">
                    <UButton
                      icon="i-lucide-upload"
                      color="neutral"
                      variant="outline"
                      block
                      :label="t('uploadImage', 'Upload image')"
                      @click="fileInput?.click()"
                    />
                    <USeparator :label="t('or', 'or')" />
                  </template>
                  <form
                    class="flex flex-col gap-2"
                    @submit.prevent="applyImageUrl(editor)"
                  >
                    <UInput
                      v-model="imageUrl"
                      placeholder="https://"
                      class="w-full"
                    />
                    <UInput
                      v-model="imageAlt"
                      :placeholder="t('imageAlt', 'Description (for screen readers)')"
                      class="w-full"
                    />
                    <UButton
                      type="submit"
                      :disabled="!imageUrl.trim()"
                      :label="t('addImage', 'Add image')"
                      class="self-end"
                    />
                  </form>
                </div>
              </template>
            </UPopover>
          </template>
        </UEditorToolbar>
        <UBadge
          v-if="uploading"
          color="neutral"
          variant="subtle"
          icon="i-lucide-loader-circle"
          :label="t('uploading', 'Uploading…')"
          :ui="{ leadingIcon: 'animate-spin' }"
        />
      </div>

      <UEditorSuggestionMenu
        :editor="editor"
        :items="suggestionItems"
      />
      <UEditorDragHandle :editor="editor" />
    </UEditor>
    <input
      v-if="upload"
      ref="fileInput"
      type="file"
      class="hidden"
      multiple
      :accept="imageTypes.join(',')"
      @change="onFilesPicked"
    >
  </div>
</template>
