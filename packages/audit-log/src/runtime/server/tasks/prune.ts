// Deletes the audit entries older than `auditLog.retentionDays` (see `auditPrune`). Registered only when a retention
// period is set, on `auditLog.retentionCron`; `payload.now` (an ISO date) runs it as of another moment.
export default defineTask({
  meta: {
    name: 'audit:prune',
    description: 'Delete audit log entries older than the retention period.',
  },
  async run({ payload }) {
    const now = typeof payload?.now === 'string' && !Number.isNaN(Date.parse(payload.now)) ? new Date(payload.now) : undefined
    return { result: await auditPrune({ now }) }
  },
})
