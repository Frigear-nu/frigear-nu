import type { InjectionKey } from 'vue'

/** What an app shell with its own sidebar tells `AreaNavLayout` inside it. */
export interface AreaShell {
  /** Whether a section of the area is a tab of the shell, or a page below one. */
  reaches: (link: { to?: unknown }) => boolean
}

/**
 * Provided by an app shell. `Symbol.for`, so a shell in another package (`@frigear-nu/mobile`, which does not depend on
 * this one) provides the same key without importing it.
 */
export const AREA_SHELL: InjectionKey<AreaShell> = Symbol.for('frigear-nu:area-shell')
