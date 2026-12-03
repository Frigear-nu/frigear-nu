import { defineAccess } from '@frigear-nu/auth/access'

// What the audit log adds to access control, registered in `module.ts` (`registerAccess`). Routes and tests name the
// permissions through it (`auditAccess.permissions.pii` is `'audit:pii'`). Both are sensitive: the log shows what other
// people did, so a wildcard (`*`, `audit:*`) never covers them and a host grants them by name.
export const auditAccess = defineAccess('audit', {
  permissions: {
    'pii': {
      label: 'Read the audit log',
      description: 'See who downloaded, changed and reached what, and when.',
      sensitive: true,
      grantTo: ['admin'],
    },
    'audit-export:pii': {
      label: 'Export the audit log',
      description: 'Download the audit log as a CSV file.',
      sensitive: true,
      grantTo: ['admin'],
    },
  },
})
