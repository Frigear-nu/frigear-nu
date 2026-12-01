import type { Translated } from '../translated'
import { writeMdcAttribute } from './syntax'

/** A prop of a content component, as `ContentEditor` offers it in the component's form. */
export interface ContentComponentProp {
  /** The prop as written in Markdown, e.g. `label` or `default-open`. */
  name: string
  label?: Translated
  description?: Translated
  /**
   * `string` (default) is a text field written `name="…"`; `text` a textarea; `number` a number written `:name="3"`;
   * `boolean` a switch written as a bare `name` (true) or `:name="false"`; `select` a choice of `options`; `json` a
   * textarea written bound (`:name='[…]'`) for arrays and objects; `icon` an icon name.
   */
  type?: 'string' | 'text' | 'number' | 'boolean' | 'select' | 'json' | 'icon'
  /** The component's own default, shown as the placeholder (it is not written). */
  default?: string | number | boolean
  /** The choices of a `select`. */
  options?: (string | { label: Translated, value: string })[]
  required?: boolean
}

/** A component `ContentEditor` offers in its "Insert component" menu, the `/` menu and the component cards. */
export interface ContentComponentDefinition {
  label?: Translated
  description?: Translated
  /** An icon name, e.g. `i-lucide-images`. */
  icon?: string
  props?: ContentComponentProp[]
  /** Takes slot content (Markdown between the fences). Defaults to `true` for blocks. */
  slot?: boolean
  /** Written inline (`:name{…}`) instead of as a block (`::name{…}` … `::`). */
  inline?: boolean
  /**
   * The Markdown inserted, e.g. `::content-collapsible{label="Read more"}\nText\n::`. Defaults to the name with the
   * required props that have a default, and an empty slot.
   */
  snippet?: string
  /** Hide it from the insert menus while existing ones keep their card (a deprecated component). */
  hidden?: boolean
}

/** `appConfig.frigearUi.contentComponents`: the components, keyed by their name as written in Markdown (`perk-list`). */
export type ContentComponentRegistry = Record<string, ContentComponentDefinition | false | null | undefined>

/** A registered component with its name. */
export type ContentComponent = ContentComponentDefinition & { name: string }

/** The registry of an app config, without removed (`false`) entries. */
export function contentComponentsOf(appConfig: unknown): ContentComponent[] {
  const registry = (appConfig as { frigearUi?: { contentComponents?: ContentComponentRegistry } } | null | undefined)?.frigearUi?.contentComponents
  if (!registry || typeof registry !== 'object') return []
  return Object.entries(registry)
    .filter((entry): entry is [string, ContentComponentDefinition] => !!entry[1] && typeof entry[1] === 'object')
    .map(([name, definition]) => ({ ...definition, name }))
}

/** The Markdown a component is inserted with: its `snippet`, or the name with its defaulted required props. */
export function contentComponentSnippet(component: ContentComponent): string {
  if (component.snippet) return component.snippet
  const attributes = (component.props ?? [])
    .filter(prop => prop.required && prop.default !== undefined && prop.default !== '')
    .map(prop => writeMdcAttribute(prop.name, prop.default, { json: prop.type === 'json' }))
    .filter(Boolean)
  const attrs = attributes.length ? `{${attributes.join(' ')}}` : ''
  if (component.inline) return `:${component.name}${attrs || '{}'}`
  return `::${component.name}${attrs}\n::`
}
