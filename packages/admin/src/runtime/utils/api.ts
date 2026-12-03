// Typed paths of the admin module's HTTP routes, for app code, tests and docs. Published as `@frigear-nu/admin/api`.
import type { AdminAttentionDto, AdminAttentionItemDto, AdminAttentionResult, AdminAttentionSeverity, AdminSearchReindexDto } from '../../types'

export type { AdminAttentionDto, AdminAttentionItemDto, AdminAttentionResult, AdminAttentionSeverity, AdminSearchReindexDto }

/** The admin module's own API. */
export const adminApi = {
  /**
   * `GET`: the "Needs attention" checks of the dashboard (`AdminAttentionDto`), each only for a caller holding its
   * permission. Any signed-in user may call it; without any of the permissions the list is empty. Only when a module
   * registered a check (`extendAdminAttention`).
   */
  attention: '/api/admin/attention',
  search: {
    /**
     * `POST`: runs the `search:reindex` task and answers `AdminSearchReindexDto` (rows read and rewritten per table).
     * `search:reindex` (session only, admin). Only when a module registered a search index.
     */
    reindex: '/api/admin/search/reindex',
  },
} as const
