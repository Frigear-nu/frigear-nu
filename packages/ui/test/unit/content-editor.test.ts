import { describe, expect, it } from 'vitest'
import { MarkdownManager } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import type { JSONContent } from '@tiptap/core'
import { createContentComponentExtensions, MDC_BLOCK_NODE, MDC_INLINE_NODE } from '../../src/runtime/content/extensions'
import { parseMdcAttributes, readMdcAttribute, readMdcBlock, readMdcInline, setMdcAttribute, setMdcRestAttribute, writeMdcBlock } from '../../src/runtime/content/syntax'

// The editor's markdown pipeline without a DOM: markdown -> editor JSON -> markdown, through the same extensions.
const manager = () => new MarkdownManager({ extensions: [StarterKit, ...createContentComponentExtensions()] })
const roundTrip = (markdown: string) => {
  const markdownManager = manager()
  const json = markdownManager.parse(markdown)
  return { json, markdown: markdownManager.serialize(json) }
}
const nodesOf = (json: JSONContent, type: string): JSONContent[] => [
  ...(json.type === type ? [json] : []),
  ...(json.content ?? []).flatMap(child => nodesOf(child, type)),
]

describe('ContentEditor markdown round trip', () => {
  it('keeps a block component with attributes and slot content', () => {
    const markdown = '::content-collapsible{label="Read more" icon="i-lucide-info" default-open}\nSome **hidden** text.\n\n- one\n- two\n::'
    const { json, markdown: out } = roundTrip(markdown)
    const [block] = nodesOf(json, MDC_BLOCK_NODE)
    expect(block?.attrs).toMatchObject({ name: 'content-collapsible', fence: '::', rest: '{label="Read more" icon="i-lucide-info" default-open}' })
    expect(block?.attrs?.body).toBe('Some **hidden** text.\n\n- one\n- two\n')
    expect(out).toBe(markdown)
  })

  it('keeps nested components and named slots byte for byte', () => {
    const markdown = [
      '::u-container{.mt-12 .mb-16 .text-center}',
      '## Perks',
      '',
      ':::perk-list',
      '* First in line',
      '* Voting rights',
      ':::',
      '',
      '  :::membership-pricing',
      '  :::',
      '::',
    ].join('\n')
    const { json, markdown: out } = roundTrip(markdown)
    expect(nodesOf(json, MDC_BLOCK_NODE)).toHaveLength(1)
    expect(out).toBe(markdown)
  })

  it('counts components of the same depth and skips fences in code blocks', () => {
    const markdown = '::outer\n::inner\ntext\n::\n```md\n::\n```\nafter\n::'
    const { json, markdown: out } = roundTrip(markdown)
    const [block] = nodesOf(json, MDC_BLOCK_NODE)
    expect(block?.attrs?.name).toBe('outer')
    expect(block?.attrs?.body).toBe('::inner\ntext\n::\n```md\n::\n```\nafter\n')
    expect(out).toBe(markdown)
  })

  it('keeps attributes with quotes, braces and bindings', () => {
    const markdown = `::hero-image-carousel{:images='[{"src":"/a.jpg","alt":"A {b}"}]' aria-label="It's \\"here\\"" #top .rounded}\n::`
    expect(roundTrip(markdown).markdown).toBe(markdown)
  })

  it('keeps unknown components, YAML props and trailing spaces on the fences', () => {
    const markdown = '::something-new{foo=bar}  \n---\nitems:\n  - a\n---\n#title\nHello\n::  '
    const { json, markdown: out } = roundTrip(markdown)
    expect(nodesOf(json, MDC_BLOCK_NODE)[0]?.attrs?.name).toBe('something-new')
    expect(out).toBe(markdown)
  })

  it('keeps empty components and components between other blocks', () => {
    const markdown = '# Title\n\nIntro text.\n\n::membership-pricing\n::\n\nMore text.\n\n::social-links\n\n::'
    const { json, markdown: out } = roundTrip(markdown)
    expect(nodesOf(json, MDC_BLOCK_NODE).map(node => node.attrs?.body)).toEqual(['', '\n'])
    expect(out).toBe(markdown)
  })

  it('reads inline components inside text', () => {
    const markdown = 'Call us :icon{name="i-lucide-phone"} or see :badge[New **thing**]{color="primary"} today.\n\n:responsive-image{desktop="/d.jpg" mobile="/m.jpg" alt="A \'quoted\' alt"}'
    const { json, markdown: out } = roundTrip(markdown)
    const inline = nodesOf(json, MDC_INLINE_NODE)
    expect(inline.map(node => node.attrs?.name)).toEqual(['icon', 'badge', 'responsive-image'])
    expect(inline[1]?.attrs).toMatchObject({ label: '[New **thing**]', attrs: '{color="primary"}' })
    expect(out).toBe(markdown)
  })

  it('leaves colons that are not components as text', () => {
    const markdown = 'Time: 10:30, see https://example.com and foo:bar[x] or :bare words.\n\n::not a component\n\n::unclosed{a="b"}'
    const { json } = roundTrip(markdown)
    expect(nodesOf(json, MDC_INLINE_NODE)).toHaveLength(0)
    expect(nodesOf(json, MDC_BLOCK_NODE)).toHaveLength(0)
  })

  it('reads components inside lists and blockquotes', () => {
    const markdown = '- item :icon{name="x"}\n- other\n\n> ::note\n> quoted\n> ::'
    const { json, markdown: out } = roundTrip(markdown)
    expect(nodesOf(json, MDC_INLINE_NODE)).toHaveLength(1)
    expect(nodesOf(json, MDC_BLOCK_NODE)).toHaveLength(1)
    expect(out).toBe(markdown)
  })
})

describe('MDC syntax helpers', () => {
  it('reads and writes a block', () => {
    const source = readMdcBlock('::note{type="info"}\nText\n::\nafter')
    expect(source?.raw).toBe('::note{type="info"}\nText\n::\n')
    expect(writeMdcBlock(source!)).toBe('::note{type="info"}\nText\n::')
    expect(readMdcBlock('::note\nno end')).toBeUndefined()
  })

  it('reads inline components only with a label or attributes', () => {
    expect(readMdcInline(':icon{name="x"} rest')?.raw).toBe(':icon{name="x"}')
    expect(readMdcInline(':kbd[Ctrl [K]]')?.label).toBe('[Ctrl [K]]')
    expect(readMdcInline(':bare text')).toBeUndefined()
    expect(readMdcInline(':broken{a="b"')).toBeUndefined()
  })

  it('parses attributes', () => {
    expect(parseMdcAttributes('{title="A b" :count="3" open #id .a.b plain=yes}').map(({ key, value }) => [key, value])).toEqual([
      ['title', 'A b'],
      [':count', '3'],
      ['open', null],
      ['#id', null],
      ['.a.b', null],
      ['plain', 'yes'],
    ])
    expect(readMdcAttribute('{:count="3" open label=\'x\'}', 'count')).toBe(3)
    expect(readMdcAttribute('{:count="3" open label=\'x\'}', 'open')).toBe(true)
    expect(readMdcAttribute('{:count="3" open label=\'x\'}', 'label')).toBe('x')
  })

  it('changes one attribute and keeps the others as written', () => {
    expect(setMdcAttribute('{a=\'x\'  b="y" .cls}', 'b', 'z')).toBe('{a=\'x\' b="z" .cls}')
    expect(setMdcAttribute('{a="x"}', 'title', 'Say "hi"')).toBe('{a="x" title=\'Say "hi"\'}')
    expect(setMdcAttribute('{a="x" :n="1"}', 'n', 5)).toBe('{a="x" :n="5"}')
    expect(setMdcAttribute('{a="x"}', 'open', true)).toBe('{a="x" open}')
    expect(setMdcAttribute('{a="x"}', 'a', '')).toBe('')
    expect(setMdcRestAttribute('[Label]{a="x"} ', 'b', 'y')).toBe('[Label]{a="x" b="y"} ')
    expect(setMdcRestAttribute('', 'b', 'y')).toBe('{b="y"}')
  })
})
