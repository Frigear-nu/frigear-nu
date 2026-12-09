// Stands in for a host that keeps its own column on `users` (`server/db/extend.sqlite.ts`): it badges crew members from
// the user rows crew already loaded with them (no query here).
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('crew:members', ({ members, users }) => {
    users.forEach((user, index) => {
      if (user.id !== members[index]!.userId) throw new Error('test: crew:members users are out of order')
      if (user.flagged) members[index]!.badges.push({ key: 'flagged', labelKey: 'test.badges.flagged', label: 'Flagged', icon: 'i-lucide-flag', color: 'warning' })
    })
  })
})

declare module '@frigear-nu/users' {
  interface UserDtoExtensions {
    flagged?: boolean | number
  }
}
