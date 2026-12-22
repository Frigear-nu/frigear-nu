/** How long the old page stays before the layout shows a skeleton, in ms: a page that is ready sooner never flashes one. */
export const PAGE_SKELETON_DELAY = 300

export interface PageLoading {
  /** The route changed: its page may still wait for its data. */
  start: () => void
  /** The page is on screen, or the navigation failed. */
  end: () => void
}

/**
 * Whether the page of the current route is taking long. Vue keeps the old page on screen until the new one's async
 * `setup` has resolved, so on a slow connection a tap seems to do nothing: after `delay`, `set(true)` lets the layout
 * show a skeleton in its place.
 */
export function createPageLoading(set: (loading: boolean) => void, delay = PAGE_SKELETON_DELAY): PageLoading {
  let timer: ReturnType<typeof setTimeout> | undefined
  const end = () => {
    clearTimeout(timer)
    timer = undefined
    set(false)
  }
  return {
    start() {
      // The skeleton of a page the user left meanwhile stays up: the next page is loading now.
      timer ??= setTimeout(() => set(true), delay)
    },
    end,
  }
}
