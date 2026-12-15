import { db } from '@nuxthub/db'

export default defineEventHandler(async (event) => {
  const { notes, userId, where } = await shiftsAssignmentNoteTarget(event)
  const [row] = await db.select({ note: notes.note }).from(notes).where(where).limit(1)
  return { userId, note: row?.note ?? '' }
})
