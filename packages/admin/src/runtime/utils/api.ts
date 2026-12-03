// Typed paths of the admin module's HTTP routes, for app code, tests and docs. Published as `@frigear-nu/admin/api`.
import type {
  AdminSearchReindexDto,
  AdminSeedRemoveDto,
  AdminSeedRunInput,
  AdminSeedSize,
  AdminSeedStatusDto,
  AdminSeedStepDto,
  AdminSeedStepResultDto,
} from '../../types'

export type {
  AdminSearchReindexDto,
  AdminSeedRemoveDto,
  AdminSeedRunInput,
  AdminSeedSize,
  AdminSeedStatusDto,
  AdminSeedStepDto,
  AdminSeedStepResultDto,
}

/** The admin module's own API. */
export const adminApi = {
  search: {
    /**
     * `POST`: runs the `search:reindex` task and answers `AdminSearchReindexDto` (rows read and rewritten per table).
     * `search:reindex` (session only, admin). Only when a module registered a search index.
     */
    reindex: '/api/admin/search/reindex',
  },
  /**
   * Demo data (Settings > Demo data). Only in builds that get the seed (development, and previews built with
   * `NUXT_SEED_ENABLED=1`); every route needs `seed:run` (session only, admin).
   */
  seed: {
    /** `GET` (query `AdminSeedRunInput`): `AdminSeedStatusDto`, the steps in run order and what is written. */
    status: '/api/admin/seed',
    /** `POST` (body `AdminSeedRunInput`): runs one step and answers `AdminSeedStepResultDto`. */
    step: (name: string) => `/api/admin/seed/${encodeURIComponent(name)}`,
    /** `DELETE` (query `step?`): removes the demo data, or one step's rows, and answers `AdminSeedRemoveDto`. */
    remove: '/api/admin/seed',
  },
} as const
