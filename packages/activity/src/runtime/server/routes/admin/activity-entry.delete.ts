import { idParams, noContent, notFound } from '@frigear-nu/module-kit/server'
import { activityAccess } from '../../../access'

// Deletes one activity entry and its scopes (`activity:admin`), for an entry that should not have been shown. The
// audit log keeps the deletion (`activity.entry.deleted`).
export default defineEventHandler(async (event) => {
  await authorize(event, activityAccess.permissions.admin)
  const { id } = await getValidatedRouterParams(event, idParams('id').parse)
  if (!await activityDelete(id)) throw notFound('There is no activity entry with this id.')
  await recordAction(event, 'activity.entry.deleted', { target: { type: 'activity-entry', id } })
  return noContent(event)
})
