// Framework-free pieces of the feed, shared by the server and tests (`@frigear-nu/activity/utils`).

/** The module name the feed's own task logs under. */
export const ACTIVITY_MODULE = 'activity'

/** The name of the feed's action listener (`registerActionListener`). */
export const ACTIVITY_LISTENER = 'activity'

/** Days an entry is kept unless `activity.retentionDays` says otherwise. */
export const ACTIVITY_DEFAULT_RETENTION_DAYS = 90

/** Repeats of one action by one person within this many minutes read as one line ("approved 5 crew applications"). */
export const ACTIVITY_GROUP_MINUTES = 60

/** The icon of an action whose catalogue entry names none, by kind. */
export const ACTIVITY_KIND_ICONS: Record<string, string> = {
  download: 'i-lucide-download',
  change: 'i-lucide-pencil',
  access: 'i-lucide-eye',
  security: 'i-lucide-shield',
  other: 'i-lucide-activity',
}

/** A scope as one text key, `operation:op_1`: what `activity:scopes:resolve` providers add to `scopes`. */
export function activityScopeKey(type: string, id: string | number): string {
  return `${type}:${id}`
}

/** A `type:id` key back as a scope; `null` when it has no type or no id. */
export function parseActivityScopeKey(key: string): { type: string, id: string } | null {
  const at = key.indexOf(':')
  if (at <= 0 || at === key.length - 1) return null
  return { type: key.slice(0, at), id: key.slice(at + 1) }
}

/** What grouping needs of a stored entry. */
export interface ActivityGroupable {
  id: string
  action: string
  actorId: string | null
  createdAt: Date
}

/** Entries of one line of the feed, newest first. */
export interface ActivityGroup<T extends ActivityGroupable> {
  entries: T[]
}

/**
 * Folds entries (newest first) into lines: a run of the same action by the same actor, each within `minutes` of the
 * one before, is one line. Answers at most `limit` lines and whether the last of them may continue past `rows` (so a
 * caller that read exactly its page size knows to stop before an unfinished group).
 */
export function groupActivity<T extends ActivityGroupable>(rows: T[], options: { limit: number, minutes?: number }): ActivityGroup<T>[] {
  const windowMs = (options.minutes ?? ACTIVITY_GROUP_MINUTES) * 60_000
  const groups: ActivityGroup<T>[] = []
  for (const row of rows) {
    const last = groups[groups.length - 1]
    const previous = last?.entries[last.entries.length - 1]
    if (last && previous && previous.action === row.action && previous.actorId === row.actorId
      && previous.createdAt.getTime() - row.createdAt.getTime() <= windowMs) {
      last.entries.push(row)
      continue
    }
    if (groups.length === options.limit) break
    groups.push({ entries: [row] })
  }
  return groups
}
