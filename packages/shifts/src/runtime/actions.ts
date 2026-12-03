import type { RecordedActionDefinition } from '@frigear-nu/module-kit/server'

/**
 * What shifts records (`recordAction`), registered in `module.ts` (`registerActions`). Labels are `audit.actions.<id>`
 * in the locale files. A published schedule is news for everyone in the operation, so it goes to the activity feed;
 * swap decisions concern two people and are for the audit log only.
 */
export const shiftsActions = {
  'shifts.schedule.published': { kind: 'change', feed: true, icon: 'i-lucide-calendar-check' },
  'shifts.swap.approved': { kind: 'change', feed: true, icon: 'i-lucide-repeat' },
  'shifts.swap.rejected': { kind: 'change', feed: true, icon: 'i-lucide-repeat' },
} satisfies Record<string, RecordedActionDefinition>
