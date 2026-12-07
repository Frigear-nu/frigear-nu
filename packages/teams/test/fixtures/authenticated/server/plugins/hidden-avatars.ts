// Stands in for a host that lets people hide their photo on public pages: `users:dto` copies its own column into the
// refs teams loads, and `teams:public:members` hides the avatar from that already-loaded ref (no query here).
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('users:dto', ({ kind, rows, dtos }) => {
    if (kind !== 'ref') return
    rows.forEach((row, index) => Object.assign(dtos[index]!, { hideAvatar: !!row.hideAvatar }))
  })
  nitro.hooks.hook('teams:public:members', ({ members, users }) => {
    members.forEach((member, index) => {
      if (users[index]?.hideAvatar) member.avatar = null
    })
  })
})

declare module '@frigear-nu/users' {
  interface UserDtoExtensions {
    hideAvatar?: boolean
  }
}
