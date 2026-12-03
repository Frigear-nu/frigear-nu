import type { Permission } from '@frigear-nu/auth/access'

export type ModuleOptions = {
  settings?: {
    /** Path prefix of the admin area. Defaults to `/admin`. */
    base?: string
    /**
     * The dashboard page at `base`. `true`/omitted = on, `false` = off (modules' own pages still get the layout),
     * or a custom path.
     */
    dashboard?: boolean | string
    /**
     * The permission (`resource:action`) needed to enter the admin area, applied as an access route rule on `<base>/**`
     * (only when `@frigear-nu/authorization` is installed) and carried by the "Admin" account-menu entry. Defaults to
     * `admin:access`, which this module registers and grants to the `admin` role. A custom permission must be registered
     * by the host. Pass `false` to set no rule and guard the area yourself. Replaces the removed `roles` setting.
     */
    permission?: Permission | false
    /**
     * Applies the `admin` layout to every page under `base` that has no layout of its own. An `admin` layout of the
     * app (`app/layouts/admin.vue`) or a layer replaces the module's and the area still renders in it. `false`
     * registers no layout and sets no layout rule. Defaults to `true`.
     */
    layout?: boolean
    /**
     * Target of the "Back to the site" link in the sidebar footer: a path (localised) or an absolute URL (another
     * host, opened as is). Defaults to the dashboard hub when `@frigear-nu/dashboard` has one ("Back to your
     * dashboard"), else `/`. `false` hides the link. Can be set per deploy with
     * `NUXT_PUBLIC_ADMIN_BACK_TO`.
     */
    backTo?: string | false
  }
}

export type PublicModuleOptions = {
  base: string
  dashboard?: string
  backTo?: string | false
  /** `backTo` was not set: the layout links to the dashboard hub when there is one. */
  backToDefault?: boolean
}

/** The answer of `POST /api/admin/search/reindex` (`adminApi.search.reindex`). */
export type AdminSearchReindexDto = {
  /** One entry per registered search index, in registration order. */
  tables: Array<{
    table: string
    /** Rows read. */
    scanned: number
    /** Rows whose search columns differed and were rewritten. */
    updated: number
  }>
}

/** A seed size: `small` (about 15 people, for CI) or `demo` (about 60). */
export type AdminSeedSize = 'small' | 'demo'

/** The options every step of one demo data run shares (the status query, the body of a step). */
export type AdminSeedRunInput = {
  /** The seed number: the same number, size and day give the same rows. Default 1. */
  seed?: number
  /** Default: the app's seed config, else `small`. */
  size?: AdminSeedSize
  /** The day the rows are relative to, as an ISO date (`2027-01-01`). Default: today. Pass the same day to every step. */
  now?: string
}

/** One step of a demo data run, in run order (`adminApi.seed.status`). */
export type AdminSeedStepDto = {
  /** A seed name (`users`, `teams`, ...) or `reindex`, the last step. */
  name: string
  kind: 'module' | 'reindex'
  dependsOn: string[]
  /** The tables the step writes (SQL names). */
  tables: string[]
  /** From the marked rows: all there, some there, none there; `unknown` for `reindex` and where seeding is refused. */
  state: 'done' | 'partial' | 'pending' | 'unknown'
  /** Rows the step writes with these options. */
  planned: number
  /** The step's demo rows in the database now. */
  present: number
}

/** The answer of `GET /api/admin/seed` (`adminApi.seed.status`). */
export type AdminSeedStatusDto = {
  /** Whether seeding may run here (a local development database, or a preview that is not indexable). */
  allowed: boolean
  /** Why not, when not allowed. */
  reason: string | null
  seed: number
  size: AdminSeedSize
  /** ISO date-time the rows are relative to. */
  now: string
  steps: AdminSeedStepDto[]
  /** Installed seeds left out of the run, and why (a missing dependency). */
  skipped: Array<{ name: string, reason: string }>
  /** Demo rows in the database now, over every step. */
  rows: number
  /** The persona logins (emails only). */
  logins: Array<{ key: string, email: string }>
  password: {
    /** `FRIGEAR_SEED_PASSWORD` or `NUXT_APP_SECRET` is set; without either the users step fails. */
    configured: boolean
    /** Derived from `NUXT_APP_SECRET`: shown once, in the answer of the step that writes the users. */
    derived: boolean
  }
}

/** The answer of `POST /api/admin/seed/:step` (`adminApi.seed.step(name)`). */
export type AdminSeedStepResultDto = {
  step: string
  seed: number
  size: AdminSeedSize
  now: string
  tables: Array<{
    table: string
    planned: number
    /** Rows inserted now. */
    inserted: number
    /** Rows that were there already (a resumed run). */
    existing: number
  }>
  /** The `reindex` step: rows read and rewritten per search index. `null` for the other steps. */
  reindex: AdminSearchReindexDto['tables'] | null
  logins: Array<{ key: string, email: string }>
  /**
   * The shared password of the demo logins: only in the answer of the step that writes the users, and only when it was
   * derived from `NUXT_APP_SECRET` (nobody knows it otherwise). Never stored or logged: show it once.
   */
  password: string | null
}

/** The answer of `DELETE /api/admin/seed` (`adminApi.seed.remove`). */
export type AdminSeedRemoveDto = {
  /** Rows deleted per table, last step first. */
  tables: Array<{ table: string, deleted: number }>
  /** Rows deleted in all. */
  deleted: number
}
