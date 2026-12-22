// Stores the module option's ladders (and the generic `default` ladder) in `team_role_ladders` once, insert-if-missing, so
// admins can edit them. It runs on the first request rather than at startup, so NuxtHub has applied the migrations by
// then. No request waits for it (`waitUntil`): until a kind is stored its option's ladder applies. Never while prerendering: there is no database binding then.
// See `loadTeamLadders`.
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.prerender) return
  nitroApp.hooks.hook('request', (event) => {
    if (getRequestHeader(event, 'x-nitro-prerender')) return
    event.waitUntil(ensureTeamLaddersSeeded())
  })
})
