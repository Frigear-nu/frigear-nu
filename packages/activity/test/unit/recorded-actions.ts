// A stand-in for the app's `#recorded-actions` registry.
export const actions = {
  'crew.member.approved': { module: 'crew', kind: 'change', feed: true, icon: 'i-lucide-user-check', labelKey: 'audit.actions.crew.member.approved' },
  'teams.member.added': { module: 'teams', kind: 'change', feed: true, labelKey: 'audit.actions.teams.member.added' },
}
export const listeners = []
