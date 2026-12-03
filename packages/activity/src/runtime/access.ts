import { defineAccess } from '@frigear-nu/auth/access'

// What the activity feed adds to access control, registered in `module.ts` (`registerAccess`). `activity:read` is the
// staff view of the whole feed (the admin dashboard's "Recent activity"); everyone signed in reads their own feed
// (`/api/activity/me`, scoped to their operations and teams) without a permission. Not sensitive: the feed holds only
// actions catalogued for it, never downloads, security changes or `data`.
export const activityAccess = defineAccess('activity', {
  permissions: {
    read: {
      label: 'Read all activity',
      description: 'See the whole activity feed on the admin dashboard, across every operation and team.',
      grantTo: ['admin'],
    },
  },
})
