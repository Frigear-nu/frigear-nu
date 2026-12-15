import { db } from '@nuxthub/db'
import { conflict } from '@frigear-nu/module-kit/server'
import { z } from 'zod'

const bodySchema = z.object({ userId: z.number().int().positive(), note: z.string().trim().max(2000) })

export default defineEventHandler(async (event) => {
  const { notes, assignmentId, userId, where } = await shiftsAssignmentNoteTarget(event)
  const body = await readValidatedBody(event, bodySchema.parse)
  if (body.userId !== userId) throw conflict('The assignment has changed hands.')
  if (body.note) {
    await db.insert(notes).values({ assignmentId, userId, note: body.note })
      .onConflictDoUpdate({ target: [notes.assignmentId, notes.userId], set: { note: body.note } })
  }
  else {
    await db.delete(notes).where(where)
  }
  return { userId, note: body.note }
})
