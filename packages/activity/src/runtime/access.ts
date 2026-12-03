import { defineAccess } from '@frigear-nu/auth/access'

// What the activity feed adds to access control, registered in `module.ts` (`registerAccess`).
// - `activity:read`, every signed-in user: their own activity (what they did, what was done to them) and what happened
//   in the teams and operations they belong to (`/api/activity/me`). Membership already limits those scopes.
// - `activity:admin`, admins: every entry (`/api/admin/activity`, one user's with `?user=`), deleting entries and
//   pruning, the admin dashboard's "Recent activity" and the Activity tab of a user.
export const activityAccess = defineAccess('activity', {
  permissions: {
    read: {
      label: 'Read your activity',
      description: 'See what you did, what was done to you, and what happened in your teams and operations.',
      implicit: true,
    },
    admin: {
      label: 'Manage all activity',
      description: 'See every activity entry, also per user, delete entries and prune old ones.',
      grantTo: ['admin'],
    },
  },
})
