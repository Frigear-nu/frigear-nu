import { activityAccess } from '../../../access'

// Runs the retention prune now (`activity:admin`): deletes the entries older than `activity.retentionDays`, as the
// nightly `activity:prune` task does. Answers how many went and the cutoff; nothing goes without a retention period.
export default defineEventHandler(async (event): Promise<{ deleted: number, before: string | null }> => {
  await authorize(event, activityAccess.permissions.admin)
  const result = await activityPrune()
  if (result.deleted) await recordAction(event, 'activity.pruned', { data: result })
  return result
})
