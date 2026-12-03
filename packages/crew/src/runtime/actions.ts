import type { RecordedActionDefinition } from '@frigear-nu/module-kit/server'

/**
 * What crew records (`recordAction`), registered in `module.ts` (`registerActions`). Labels are `audit.actions.<id>`
 * in the locale files. An approval and a person added by hand are news for the operation and the team, so they go to the
 * activity feed; the other decisions and the photo opt-out download are for the audit log only.
 */
export const crewActions = {
  'crew.member.approved': { kind: 'change', feed: true, icon: 'i-lucide-user-check' },
  'crew.member.added': { kind: 'change', feed: true, icon: 'i-lucide-user-plus' },
  'crew.member.rejected': { kind: 'change', feed: true, icon: 'i-lucide-user-x' },
  'crew.member.waitlisted': { kind: 'change', feed: true, icon: 'i-lucide-hourglass' },
  'crew.member.withdrawn': { kind: 'change', feed: true, icon: 'i-lucide-user-minus' },
  'crew.mediaOptOuts.exported': { kind: 'download' },
} satisfies Record<string, RecordedActionDefinition>
