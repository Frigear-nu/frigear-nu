import { defineAccess } from '@frigear-nu/auth/access'

// What the operations module adds to access control, registered in `module.ts` (`registerAccess`). Routes and tests
// name the permissions through it (`operationsAccess.permissions.manage` is `'operations:manage'`).
// The policy on `operations:read` (`server/policies.ts`) receives the OPERATION row: a record is readable when it is
// public, when the user takes part in it (`operations:participation:resolve`, answered by crew) or when the caller holds
// `operations:manage`.
export const operationsAccess = defineAccess('operations', {
  permissions: {
    manage: {
      label: 'Manage operations',
      description: 'Create and edit operations, move them through their statuses and delete them.',
      grantTo: ['admin'],
    },
    // Self-service: every signed-in user holds it, also without `@frigear-nu/authorization`. Which operations they
    // may read is the policy's business.
    read: {
      label: 'Read operations',
      description: 'Read the public operations and the ones you take part in.',
      implicit: true,
    },
  },
  scopes: {
    // A named scope groups the permission for token consent; the permission itself is a usable scope as well.
    operations: {
      label: 'Operations',
      description: 'Read the public operations and the ones you take part in.',
      icon: 'i-lucide-tent',
      permissions: ['operations:read'],
    },
  },
})

// The wristbands of an operation, registered with `@frigear-nu/users` only (`module.ts`, `setupWristbands`). A resource
// of its own: permission names are `resource:action`, and `operations:*` must not reach a `:pii` permission anyway.
export const operationWristbandsAccess = defineAccess('operation-wristbands', {
  permissions: {
    // Sensitive (`:pii`): it links people to the identifiers on their wrists, so no wildcard covers it; only `admin`
    // gets it here, a host grants it to its own roles by name (`authorization.roles.<role>.grant`).
    pii: {
      label: 'Manage wristbands',
      description: 'See who wears which wristband at an operation, add, edit, replace, revoke and import wristbands.',
      labelKey: 'operations.permissions.wristbandsPii',
      // Listed with the operations permissions.
      group: 'operations',
      grantTo: ['admin'],
    },
    // Self-service: every signed-in user reads their own active wristbands (the route returns only the caller's).
    me: {
      label: 'Read your wristbands',
      description: 'See the number of the wristband you wear at an operation.',
      labelKey: 'operations.permissions.wristbandsMe',
      group: 'operations',
      implicit: true,
    },
    // Self-service: every signed-in user links their own band at a current operation they take part in. The route
    // writes only the caller's own band (`userId` is the caller), so no policy is needed.
    register: {
      label: 'Add your wristband',
      description: 'Link the wristband you wear at an operation you take part in to your account.',
      labelKey: 'operations.permissions.wristbandsRegister',
      group: 'operations',
      implicit: true,
    },
  },
  scopes: {
    // For apps signing people in (the mobile app): read and add their own wristbands.
    wristbands: {
      label: 'Your wristbands',
      description: 'See the wristbands you wear and add your own.',
      labelKey: 'operations.scopes.wristbands',
      icon: 'i-lucide-ticket',
      permissions: ['operation-wristbands:me', 'operation-wristbands:register'],
    },
  },
})
