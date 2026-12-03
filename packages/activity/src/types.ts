import type { H3Event } from 'h3'

/** Something an entry happened in, or a viewer belongs to: an `operation`, a `team`, a `user`. Ids as text. */
export interface ActivityScope {
  type: string
  id: string
}

/**
 * The `activity:scopes:resolve` Nitro hook's context: add the scopes `user` belongs to, as `type:id` keys
 * (`activityScopeKey`), to `scopes`. A provider that cannot answer adds nothing (fail closed): the viewer sees less,
 * never more. The user comes from `user`, never from the session on `event` (bearer requests have none).
 */
export interface ActivityScopesContext {
  event: H3Event
  user: { id: string | number }
  scopes: Set<string>
}

/** The person who did something, as the feed shows them. */
export interface ActivityActorDto {
  id: number
  name: string | null
}

/**
 * One line of the feed: an action, or several of the same by the same person close together ("approved 5 crew
 * applications"), newest first. `count` is how many; `createdAt` is the newest of them, `since` the oldest.
 */
export interface ActivityItemDto {
  /** The newest entry's id. */
  id: string
  action: string
  module: string
  /** The catalogue's icon, or one for its kind. */
  icon: string
  /** The i18n key of the action's label (`audit.actions.<action>` unless the catalogue says otherwise). */
  labelKey: string
  /**
   * For a line about the viewer (their hub's "About you", never staff views): the i18n key of the label worded for
   * them, `audit.about.<action>` ("Approved your crew application"). Falls back to `labelKey` without a translation.
   */
  aboutLabelKey: string | null
  /**
   * Who did it; `null` for the system or a former user. Left out of a member's own feed (`/api/activity/me`): members
   * never see which staff member acted on them.
   */
  actor?: ActivityActorDto | null
  /**
   * The record, for one action; `null` for a group of several. `label` is one text or one per locale; `path` is where
   * staff open it (without the locale prefix), when it has a page.
   */
  target: { type: string, id: string, label: string | Record<string, string> | null, path: string | null } | null
  count: number
  createdAt: string
  since: string
}

/** A page of the feed, newest first. `next` is the `before` of the following page (an opaque cursor), `null` at the end. */
export interface ActivityPageDto {
  items: ActivityItemDto[]
  next: string | null
}

export interface ModuleOptions {
  /** Days an entry is kept; the `activity:prune` task deletes older ones on `retentionCron`. 90 by default; `0` keeps every entry. */
  retentionDays?: number
  /** When the prune runs, as a cron expression (nightly by default). `false` registers the task without a schedule. */
  retentionCron?: string | false
  /**
   * Where the feed shows: the admin dashboard's "Recent activity" (`activity:admin`) and the hub's "About you"
   * (what was done to each user, hidden when there is nothing). All on by default.
   */
  widgets?: {
    admin?: boolean
    hub?: boolean
    /** The "Activity" tab of a user's staff page (`activity:admin`). */
    user?: boolean
  }
}

export interface ActivityRuntimeConfig {
  /** `0` keeps every entry. */
  retentionDays: number
}
