import { defineAccess } from '@frigear-nu/auth/access'

// What documents add to access control, registered in `module.ts` (`registerAccess`). Routes and tests name the
// permissions through it (`documentsAccess.permissions.manage` is `'documents:manage'`).
// `documents:read` is implicit, and its policy (`server/policies.ts`) evaluates the grant list that applies to a folder
// or a file (its own, or its folder's). Reads go through `grantsCanRead`, so a document with a `public` grant needs no
// sign-in and everything else goes through the policy.
export const documentsAccess = defineAccess('documents', {
  permissions: {
    manage: {
      label: 'Manage documents',
      description: 'Upload, edit, move and delete documents and folders, decide who may see them, and see every one of them.',
      grantTo: ['admin'],
    },
    // Self-service: every signed-in user holds it, also without `@frigear-nu/authorization`.
    read: {
      label: 'Read documents',
      description: 'Browse and download the documents you are granted.',
      implicit: true,
    },
  },
  scopes: {
    documents: {
      label: 'Documents',
      description: 'Browse and download the documents you are granted.',
      icon: 'i-lucide-folder-open',
      permissions: ['documents:read'],
    },
  },
})
