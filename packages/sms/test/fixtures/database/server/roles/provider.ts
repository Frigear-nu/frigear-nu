import { db } from '@nuxthub/db'
import type { AuthRoleProvider } from '@frigear-nu/auth/utils'

// Test-only role provider (no `@frigear-nu/authorization`): the role follows the email domain (`@admin.test` is
// `admin`, `@crew.test` is `crew`), so the same rule applies to cookie sessions and API tokens.
const provider: AuthRoleProvider = {
  getAssignedRoles: async (_event, userId) => {
    const actor = await db.query.users.findFirst({ where: (t, { eq }) => eq(t.id, Number(userId)) })
    const match = actor?.email.match(/@([a-z]+)\.test$/)
    return match ? [match[1]!] : []
  },
  setRoles: async () => {},
}

export default provider
