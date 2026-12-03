/** What kind of action an entry records; `download` is what the viewer's "Downloads" filter shows. */
export type AuditKind = 'download' | 'change' | 'access' | 'security' | 'other'

/**
 * How the actor called: a cookie session, an API token, an OAuth access token, the system (a task or a webhook, through
 * `recordSystemAudit`), or a request nobody signed in to.
 */
export type AuditCredential = 'session' | 'token' | 'oauth' | 'system' | 'anonymous'

/** A JSON value of an entry's `data`. */
export type AuditData = Record<string, unknown>

/** The record an action was done to. */
export interface AuditTarget {
  /** The kind of record, such as `subscription-plan` or `document`. */
  type: string
  /** Its id, as text. */
  id: string | number
}

/** What `recordAudit` and `recordSystemAudit` take. */
export interface AuditEntryInput {
  /** What happened, as `<module>.<thing>.<verb>`: `subscriptions.members.exported`. Its label is `audit.actions.<action>`. */
  action: string
  kind: AuditKind
  /** The module that records it: `subscriptions`. */
  module: string
  target?: AuditTarget | null
  /** Filters, a row count, a format. Never free-text search terms or personal data: the log keeps it for good. */
  data?: AuditData | null
  /**
   * The actor, when the request's own caller is not it (a sign-in, before the session exists). Left out, it is the
   * caller of the request.
   */
  actorId?: string | number | null
}

/** What `recordDownload` takes: the same for every download, so the log reads them alike. */
export interface AuditDownloadInput {
  /** `subscriptions.members.exported`. */
  action: string
  module: string
  /** `csv`, `xlsx`, `pdf`, `json`, ... */
  format: string
  /** How many rows (or files) went out. */
  rowCount: number
  /** The filters the export applied, by key. Leave free-text search out: `searched: true` says one was used. */
  filters?: Record<string, unknown>
  target?: AuditTarget | null
  /** Anything else worth keeping, under the same rule as `data`. */
  data?: AuditData | null
}

/** The `audit:recorded` Nitro hook's context: the entry as stored. */
export interface AuditRecordedContext {
  entry: AuditEntryDto
}

/** The actor of an entry, as the log shows them. */
export interface AuditActorDto {
  id: number
  name: string | null
}

/** One entry of the log, as `audit:pii` holders get it. */
export interface AuditEntryDto {
  id: string
  action: string
  kind: AuditKind
  module: string
  actorId: string | null
  /** The actor's name, when they are a user that still exists. */
  actor: AuditActorDto | null
  credential: AuditCredential
  targetType: string | null
  targetId: string | null
  data: AuditData | null
  createdAt: string
}

export interface ModuleOptions {
  /**
   * Days an entry is kept. Unset (the default) keeps every entry for good. Set, the `audit:prune` task deletes older
   * entries on `retentionCron`, and records each prune in the log (`audit.pruned`).
   */
  retentionDays?: number
  /** When the prune runs, as a cron expression (nightly by default). `false` registers the task without a schedule. */
  retentionCron?: string | false
  settings?: {
    pages?: {
      /** The staff page. `true` (the default, with `@frigear-nu/admin`) is `/admin/audit-log`; `false` turns it off. */
      admin?: boolean | string
    }
  }
}

export interface AuditRuntimeConfig {
  /** `0` keeps every entry. */
  retentionDays: number
}

export interface PublicModuleOptions {
  pages: {
    admin?: string
  }
}
