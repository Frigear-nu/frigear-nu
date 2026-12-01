import { Node } from '@tiptap/core'
import type { NodeViewRenderer } from '@tiptap/core'
import { findMdcBlockStart, findMdcInlineStart, readMdcBlock, readMdcInline, writeMdcBlock, writeMdcInline } from './syntax'
import type { MdcBlockSource, MdcInlineSource } from './syntax'

/** The node names of the component extensions, in the editor's JSON. */
export const MDC_BLOCK_NODE = 'mdcBlock'
export const MDC_INLINE_NODE = 'mdcInline'

export interface ContentComponentExtensionOptions {
  /** Node view of block components (the editor's card); none renders a plain placeholder (tests, read-only use). */
  blockView?: NodeViewRenderer
  /** Node view of inline components. */
  inlineView?: NodeViewRenderer
}

/** A text attribute copied to and from a `data-*` HTML attribute, so components survive copy and paste. */
const textAttribute = (name: string, fallback = '') => ({
  default: fallback,
  parseHTML: (element: HTMLElement) => element.getAttribute(`data-${name}`) ?? fallback,
  renderHTML: (attributes: Record<string, unknown>) => ({ [`data-${name}`]: String(attributes[name] ?? fallback) }),
})

/**
 * The MDC component nodes of `ContentEditor`: a block (`::name{attrs}` … `::`) and an inline (`:name[label]{attrs}`)
 * atom. Both keep the component's source text in their attributes and write it back unchanged, so components the
 * editor knows nothing about, attributes it has no field for and nested components all survive a round trip.
 */
export function createContentComponentExtensions(options: ContentComponentExtensionOptions = {}) {
  const block = Node.create({
    name: MDC_BLOCK_NODE,
    group: 'block',
    atom: true,
    selectable: true,
    draggable: true,
    // Before paragraphs, so a component line never becomes text.
    priority: 1100,

    addAttributes() {
      return {
        fence: textAttribute('fence', '::'),
        name: textAttribute('name'),
        rest: textAttribute('rest'),
        body: textAttribute('body'),
        close: textAttribute('close'),
      }
    },

    parseHTML() {
      return [{ tag: 'div[data-mdc-block]' }]
    },

    renderHTML({ HTMLAttributes }) {
      return ['div', { ...HTMLAttributes, 'data-mdc-block': '' }, `${HTMLAttributes['data-fence'] ?? '::'}${HTMLAttributes['data-name'] ?? ''}`]
    },

    addNodeView() {
      return options.blockView ?? null
    },

    markdownTokenName: MDC_BLOCK_NODE,

    markdownTokenizer: {
      name: MDC_BLOCK_NODE,
      level: 'block',
      start: (src: string) => findMdcBlockStart(src),
      tokenize: (src: string) => {
        const found = readMdcBlock(src)
        if (!found) return undefined
        const { raw, ...source } = found
        return { type: MDC_BLOCK_NODE, raw, source }
      },
    },

    parseMarkdown: token => ({ type: MDC_BLOCK_NODE, attrs: { ...(token.source as MdcBlockSource) } }),

    renderMarkdown: node => writeMdcBlock(node.attrs as MdcBlockSource),
  })

  const inline = Node.create({
    name: MDC_INLINE_NODE,
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    draggable: true,

    addAttributes() {
      return {
        name: textAttribute('name'),
        label: textAttribute('label'),
        attrs: textAttribute('attrs'),
      }
    },

    parseHTML() {
      return [{ tag: 'span[data-mdc-inline]' }]
    },

    renderHTML({ HTMLAttributes }) {
      return ['span', { ...HTMLAttributes, 'data-mdc-inline': '' }, `:${HTMLAttributes['data-name'] ?? ''}`]
    },

    renderText({ node }) {
      return writeMdcInline(node.attrs as MdcInlineSource)
    },

    addNodeView() {
      return options.inlineView ?? null
    },

    markdownTokenName: MDC_INLINE_NODE,

    markdownTokenizer: {
      name: MDC_INLINE_NODE,
      level: 'inline',
      start: (src: string) => findMdcInlineStart(src),
      tokenize: (src: string, tokens) => {
        // `foo:bar[x]` is a word with a colon, not a component.
        const previous = tokens.at(-1)?.raw
        if (previous && /[\w:\\]$/.test(previous)) return undefined
        const found = readMdcInline(src)
        if (!found) return undefined
        const { raw, ...source } = found
        return { type: MDC_INLINE_NODE, raw, source }
      },
    },

    parseMarkdown: token => ({ type: MDC_INLINE_NODE, attrs: { ...(token.source as MdcInlineSource) } }),

    renderMarkdown: node => writeMdcInline(node.attrs as MdcInlineSource),
  })

  return [block, inline]
}
