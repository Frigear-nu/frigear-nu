// The MDC component syntax (`::name{attrs}` blocks and inline `:name[label]{attrs}`), read and written as text so the
// editor never changes a component it was not asked to change: whatever is between the fences, and every attribute,
// is kept byte for byte. No dependency on tiptap or Vue: the editor extensions and the unit tests share it.

/** A block component as written: `<fence><name><rest>\n<body><fence>`. */
export interface MdcBlockSource {
  /** The colons of the fences: `::` at the top level, `:::` for a component nested in another, ... */
  fence: string
  /** The component name as written, e.g. `perk-list`. */
  name: string
  /** The rest of the opening line, kept as is: `{attrs}`, `[label]{attrs}`, trailing spaces, or empty. */
  rest: string
  /** The lines between the fences, each ending in `\n` (`''` for none). Nested components and `#slot`s stay text. */
  body: string
  /** The closing line as written (the fence, maybe with trailing spaces); the fence when left out. */
  close?: string
}

/** An inline component as written: `:<name><label><attrs>`. */
export interface MdcInlineSource {
  name: string
  /** `[text]` with the brackets, or empty. */
  label: string
  /** `{attrs}` with the braces, or empty. */
  attrs: string
}

const NAME = '[a-z][\\w-]*'
const OPEN_LINE = new RegExp(`^(:{2,})(${NAME})((?:[[{\\s].*)?)$`, 'i')
const CODE_FENCE = /^ {0,3}(`{3,}|~{3,})/

/** The opening line's rest must be attributes, a label or nothing: `::note some text` is not a component. */
const isOpeningRest = (rest: string) => !rest.trim() || /^[[{]/.test(rest)

/** The index of the first block component's opening line in `src`, or -1 (lets marked end a paragraph there). */
export function findMdcBlockStart(src: string): number {
  const match = new RegExp(`(^|\\n):{2,}${NAME}`, 'i').exec(src)
  return match ? match.index + match[1]!.length : -1
}

/**
 * Reads a block component at the start of `src`, up to its closing fence (the same number of colons, alone on its
 * line). Components of the same depth nest by counting; a fence inside a fenced code block does not count. Without a
 * closing fence it is not read as a component (and stays text).
 */
export function readMdcBlock(src: string): (MdcBlockSource & { raw: string }) | undefined {
  const firstEnd = src.indexOf('\n')
  const firstLine = firstEnd === -1 ? src : src.slice(0, firstEnd)
  const open = OPEN_LINE.exec(firstLine)
  if (!open || !isOpeningRest(open[3]!)) return undefined
  const fence = open[1]!
  if (firstEnd === -1) return undefined
  let depth = 1
  let codeFence: string | null = null
  let position = firstEnd + 1
  while (position <= src.length) {
    const lineEnd = src.indexOf('\n', position)
    const line = lineEnd === -1 ? src.slice(position) : src.slice(position, lineEnd)
    const code = CODE_FENCE.exec(line)
    if (codeFence) {
      if (code && code[1]![0] === codeFence[0] && code[1]!.length >= codeFence.length && !line.trim().slice(code[1]!.length).trim()) codeFence = null
    }
    else if (code) {
      codeFence = code[1]!
    }
    else if (line.trimEnd() === fence) {
      depth--
      if (depth === 0) {
        const end = lineEnd === -1 ? src.length : lineEnd + 1
        return {
          fence,
          name: open[2]!,
          rest: open[3]!,
          body: src.slice(firstEnd + 1, position),
          close: line,
          raw: src.slice(0, end),
        }
      }
    }
    else {
      const nested = OPEN_LINE.exec(line)
      if (nested && nested[1] === fence && isOpeningRest(nested[3]!)) depth++
    }
    if (lineEnd === -1) break
    position = lineEnd + 1
  }
  return undefined
}

/** Writes a block component back, exactly as read when nothing changed. */
export function writeMdcBlock(source: MdcBlockSource): string {
  return `${source.fence}${source.name}${source.rest}\n${source.body}${source.close || source.fence}`
}

/** The index of a balanced `open`…`close` group starting at `start` (quotes inside are skipped), or -1. */
function scanGroup(src: string, start: number, open: string, close: string): number {
  if (src[start] !== open) return -1
  let depth = 0
  let quote: string | null = null
  for (let index = start; index < src.length; index++) {
    const char = src[index]!
    if (char === '\n' && open === '{') return -1
    if (quote) {
      if (char === quote) quote = null
      continue
    }
    if (open === '{' && (char === '"' || char === '\'')) {
      quote = char
      continue
    }
    if (open === '[' && char === '\\') {
      index++
      continue
    }
    if (char === open) depth++
    else if (char === close && --depth === 0) return index
  }
  return -1
}

const INLINE_START = new RegExp(`(^|[^\\w:\\\\]):${NAME}[[{]`, 'i')

/** The index of the first inline component in `src`, or -1. A colon after a letter (`foo:bar[x]`) is not one. */
export function findMdcInlineStart(src: string): number {
  const match = INLINE_START.exec(src)
  return match ? match.index + match[1]!.length : -1
}

/**
 * Reads an inline component at the start of `src`: `:name` followed by `[label]`, `{attrs}` or both. A bare `:name`
 * is left as text, so ordinary colons never turn into components.
 */
export function readMdcInline(src: string): (MdcInlineSource & { raw: string }) | undefined {
  const match = new RegExp(`^:(${NAME})`, 'i').exec(src)
  if (!match) return undefined
  let position = match[0].length
  let label = ''
  let attrs = ''
  if (src[position] === '[') {
    const end = scanGroup(src, position, '[', ']')
    if (end === -1) return undefined
    label = src.slice(position, end + 1)
    position = end + 1
  }
  if (src[position] === '{') {
    const end = scanGroup(src, position, '{', '}')
    if (end === -1) return undefined
    attrs = src.slice(position, end + 1)
    position = end + 1
  }
  if (!label && !attrs) return undefined
  return { name: match[1]!, label, attrs, raw: src.slice(0, position) }
}

export function writeMdcInline(source: MdcInlineSource): string {
  return `:${source.name}${source.label}${source.attrs}`
}

/** One attribute of `{...}`: `key="value"`, `:key='json'`, a bare `key` (true), `#id` or `.class`. */
export interface MdcAttribute {
  /** As written, without the value: `title`, `:items`, `#intro`, `.mt-4`. */
  key: string
  /** The unquoted value; `null` for a bare key, an id or a class. */
  value: string | null
  /** The text as written, kept when the attribute is not changed. */
  raw: string
}

/** The `{...}` part of a block's rest (`[label]{attrs}` → `{attrs}`), with its position. */
export function attributesOfRest(rest: string): { start: number, end: number } | null {
  let position = 0
  if (rest[0] === '[') {
    const end = scanGroup(rest, 0, '[', ']')
    if (end === -1) return null
    position = end + 1
  }
  if (rest[position] !== '{') return null
  const end = scanGroup(rest, position, '{', '}')
  return end === -1 ? null : { start: position, end: end + 1 }
}

/** Splits `{...}` (with or without the braces) into its attributes. Unparseable text becomes one bare attribute. */
export function parseMdcAttributes(text: string): MdcAttribute[] {
  const inner = text.startsWith('{') && text.endsWith('}') ? text.slice(1, -1) : text
  const attributes: MdcAttribute[] = []
  let index = 0
  while (index < inner.length) {
    while (index < inner.length && /\s/.test(inner[index]!)) index++
    if (index >= inner.length) break
    const start = index
    while (index < inner.length && !/[\s=]/.test(inner[index]!)) index++
    const key = inner.slice(start, index)
    let value: string | null = null
    if (inner[index] === '=') {
      index++
      const quote = inner[index]
      if (quote === '"' || quote === '\'') {
        const end = inner.indexOf(quote, index + 1)
        const close = end === -1 ? inner.length : end
        value = inner.slice(index + 1, close)
        index = close + 1
      }
      else {
        const valueStart = index
        while (index < inner.length && !/\s/.test(inner[index]!)) index++
        value = inner.slice(valueStart, index)
      }
    }
    attributes.push({ key, value, raw: inner.slice(start, Math.min(index, inner.length)) })
  }
  return attributes
}

/** The attribute for a prop, by its name: `title` or the bound `:title`. */
export function findMdcAttribute(attributes: MdcAttribute[], name: string): MdcAttribute | undefined {
  return attributes.find(attribute => attribute.key === name || attribute.key === `:${name}`)
}

/** A prop value as the editor's form sets it. */
export type MdcAttributeValue = string | number | boolean | null | undefined

/** Quotes a value for MDC: double quotes, single quotes when the value has double quotes. */
function quote(value: string): string {
  if (!value.includes('"')) return `"${value}"`
  if (!value.includes('\'')) return `'${value}'`
  return `"${value.replace(/"/g, '&quot;')}"`
}

/** The text of one prop: a string as `name="…"`, `true` as a bare `name`, a number or `false` bound (`:name="3"`). */
export function writeMdcAttribute(name: string, value: MdcAttributeValue, options: { json?: boolean } = {}): string | null {
  if (value === undefined || value === null || value === '') return null
  if (value === true) return name
  if (typeof value === 'number' || value === false) return `:${name}="${String(value)}"`
  return options.json ? `:${name}=${quote(value)}` : `${name}=${quote(value)}`
}

/**
 * Sets one prop in a `{...}` text and returns the new text: the other attributes keep their exact text, the prop keeps
 * its place. An empty value removes it; with nothing left the braces go too.
 */
export function setMdcAttribute(text: string, name: string, value: MdcAttributeValue, options: { json?: boolean } = {}): string {
  const attributes = parseMdcAttributes(text)
  const written = writeMdcAttribute(name, value, options)
  const existing = findMdcAttribute(attributes, name)
  let parts: string[]
  if (existing) {
    parts = attributes.flatMap(attribute => attribute === existing ? (written ? [written] : []) : [attribute.raw])
  }
  else {
    parts = [...attributes.map(attribute => attribute.raw), ...(written ? [written] : [])]
  }
  return parts.length ? `{${parts.join(' ')}}` : ''
}

/** Sets one prop in a block's rest (`[label]{attrs}`), keeping the label and anything after the braces. */
export function setMdcRestAttribute(rest: string, name: string, value: MdcAttributeValue, options: { json?: boolean } = {}): string {
  const range = attributesOfRest(rest)
  if (!range) {
    const written = setMdcAttribute('', name, value, options)
    const label = rest[0] === '[' ? rest.slice(0, scanGroup(rest, 0, '[', ']') + 1) : ''
    return `${label}${written}${rest.slice(label.length)}`
  }
  return `${rest.slice(0, range.start)}${setMdcAttribute(rest.slice(range.start, range.end), name, value, options)}${rest.slice(range.end)}`
}

/** The `{...}` text of a block's rest, or `''`. */
export function restAttributes(rest: string): string {
  const range = attributesOfRest(rest)
  return range ? rest.slice(range.start, range.end) : ''
}

/** Reads a prop for the form: bound values (`:count="3"`) as JSON when they parse, a bare key as `true`. */
export function readMdcAttribute(text: string, name: string): MdcAttributeValue {
  const attribute = findMdcAttribute(parseMdcAttributes(text), name)
  if (!attribute) return undefined
  if (attribute.value === null) return true
  if (attribute.key.startsWith(':')) {
    try {
      const parsed: unknown = JSON.parse(attribute.value)
      if (typeof parsed === 'number' || typeof parsed === 'boolean') return parsed
    }
    catch {
      // Not JSON: the raw text.
    }
  }
  return attribute.value
}
