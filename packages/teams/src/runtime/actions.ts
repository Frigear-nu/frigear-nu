import type { RecordedActionDefinition } from '@frigear-nu/module-kit/server'

/**
 * What teams records (`recordAction`), registered in `module.ts` (`registerActions`). Labels are `audit.actions.<id>`
 * in the locale files. A new member is news for the team, so it goes to the activity feed; role and status changes and
 * removals are for the audit log only.
 */
export const teamsActions = {
  'teams.member.added': { kind: 'change', feed: true, icon: 'i-lucide-user-plus' },
  'teams.member.changed': { kind: 'change', feed: true, icon: 'i-lucide-user-cog' },
  'teams.member.removed': { kind: 'change', feed: true, icon: 'i-lucide-user-minus' },
} satisfies Record<string, RecordedActionDefinition>
