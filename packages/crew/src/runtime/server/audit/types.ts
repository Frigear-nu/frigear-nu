/** What a crew download records: the row count, the operation it came from and anything else worth keeping. */
export type CrewDownloadAudit = {
  /** The audit action, e.g. `<module>.<thing>.exported` (the caller registers its label). */
  action: string
  format: string
  rowCount: number
  target?: { type: string, id: string | number } | null
  filters?: Record<string, unknown>
  data?: Record<string, unknown>
}
