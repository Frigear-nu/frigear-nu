import type { H3Event } from 'h3'
import { idParams } from '@frigear-nu/module-kit/server'
import { and, eq } from 'drizzle-orm'
import { schema } from '@nuxthub/db'
import { shiftsAccess } from '../../access'

export async function shiftsAssignmentNoteTarget(event: H3Event) {
  await authorize(event, shiftsAccess.permissions.lead)
  const { assignmentId } = await getValidatedRouterParams(event, idParams('assignmentId').parse)
  const { shift, assignment } = await getShiftAssignmentEntryOr404(assignmentId)
  await authorize(event, shiftsAccess.permissions.lead, { teamId: shift.teamId })
  setResponseHeader(event, 'cache-control', 'private, no-store')
  const notes = schema.shiftAssignmentNotes
  const userId = assignment.userId
  return { assignmentId, userId, notes, where: and(eq(notes.assignmentId, assignmentId), eq(notes.userId, userId)) }
}
