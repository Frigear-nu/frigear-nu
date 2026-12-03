/** What the members export records: the row count and the filters it applied (never the search text). */
export type SubscriptionsExportAudit = {
  rowCount: number
  filters: Record<string, unknown>
  data?: Record<string, unknown>
}
