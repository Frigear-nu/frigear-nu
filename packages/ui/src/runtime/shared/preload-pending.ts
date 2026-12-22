import { getScope } from './cached-fetch-storage'

// The keys a running preload (`loadPreload(area, { keys })`) will answer, so a `useCachedFetch` that mounts meanwhile waits for
// it instead of sending its own request. Browser only: the server waits for the preload before it renders.

interface Announced {
  answer: Promise<Record<string, unknown> | undefined>
  /** Whose data was asked for: never handed to the next user. */
  owner: string | null | undefined
}

/** How long an answer nobody took yet is kept: a component whose code loads after the response still finds it. */
const KEEP_MS = 10_000

const announced = new Map<string, Announced>()

/** Says that `answer` will hold the data of `keys` (`undefined` when the request failed). */
export function announcePreload(keys: readonly string[], answer: Announced['answer']): void {
  const entry: Announced = { answer, owner: getScope() }
  for (const key of keys) announced.set(key, entry)
  const drop = () => {
    for (const key of keys) if (announced.get(key) === entry) announced.delete(key)
  }
  void answer.catch(() => undefined).then(() => setTimeout(drop, KEEP_MS))
}

/** Whether a preload is on its way (or just landed) for `key`. */
export const isPreloadAnnounced = (key: string): boolean => announced.has(key)

/**
 * The preloaded data of `key`, once: the next call (a refresh) gets `undefined` and asks the server. `undefined` too when
 * the preload failed, left the key out, or was made for another user.
 */
export async function takePreloaded(key: string): Promise<{ data: unknown } | undefined> {
  const entry = announced.get(key)
  if (!entry) return undefined
  announced.delete(key)
  const data = await entry.answer.catch(() => undefined)
  if (!data || data[key] === undefined || entry.owner !== getScope()) return undefined
  return { data: data[key] }
}
