import { z } from 'zod'
import { db } from '@nuxthub/db'
import { defineGrantKind } from '@frigear-nu/auth/grants'
import { getEffectiveRoles } from '#imports'

// The `role` kind belongs to `@frigear-nu/authorization`, which this fixture leaves out. This stand-in matches auth's
// effective roles, and lists as members the users whose email ends in `@<role>.test` (the role provider's rule).
export default defineGrantKind<{ kind: 'role', role: string }>('role', {
  schema: z.strictObject({ kind: z.literal('role'), role: z.string().trim().min(1).max(64) }),
  async matches({ event, user, grant }) {
    if (!user) return false
    return (await getEffectiveRoles(event, user as Parameters<typeof getEffectiveRoles>[1])).includes(grant.role)
  },
  async members({ grants }) {
    const users = await db.query.users.findMany()
    return users.filter(user => grants.some(grant => user.email.endsWith(`@${grant.role}.test`))).map(user => String(user.id))
  },
})
