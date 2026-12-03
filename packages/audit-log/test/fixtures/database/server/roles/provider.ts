import { db } from '@nuxthub/db'
import type { AuthRoleProvider } from '@frigear-nu/auth/utils'

// Test-only role provider (no `@frigear-nu/authorization`): the role follows the email domain, so the same rule
// applies to cookie sessions and API tokens alike.
//   @admin.test   -> `admin` (`*`, `audit:pii`, `audit-export:pii`)
//   @auditor.test -> `auditor` (`audit:pii` only)
//   @wild.test    -> `wild` (`*`, which never covers the audit permissions)
const ROLES: Record<string, string[]> = {
  '@admin.test': ['admin'],
  '@auditor.test': ['auditor'],
  '@wild.test': ['wild'],
}

const provider: AuthRoleProvider = {
  getAssignedRoles: async (_event, userId) => {
    const actor = await db.query.users.findFirst({ where: (t, { eq }) => eq(t.id, Number(userId)) })
    const domain = Object.keys(ROLES).find(suffix => actor?.email.endsWith(suffix))
    return domain ? ROLES[domain]! : []
  },
  setRoles: async () => {},
}

export default provider
