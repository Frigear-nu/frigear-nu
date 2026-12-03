// Deletes the feed entries older than `activity.retentionDays` (90 by default, see `activityPrune`), on
// `activity.retentionCron`; `payload.now` (an ISO date) runs it as of another moment.
export default defineTask({
  meta: {
    name: 'activity:prune',
    description: 'Delete activity feed entries older than the retention period.',
  },
  async run({ payload }) {
    const now = typeof payload?.now === 'string' && !Number.isNaN(Date.parse(payload.now)) ? new Date(payload.now) : undefined
    return { result: await activityPrune({ now }) }
  },
})
