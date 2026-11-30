// Creates the `teams.seed` teams whose slug is free, once, on the first request (NuxtHub has applied the migrations by
// then). Opt-in: nothing runs unless `teams.seed.enabled` is on (e.g. `NUXT_TEAMS_SEED_ENABLED=true`). Registered only
// when the option lists teams. Never while prerendering: there is no database binding then.
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.prerender) return
  nitroApp.hooks.hook('request', async (event) => {
    if (getRequestHeader(event, 'x-nitro-prerender')) return
    await ensureTeamLaddersSeeded()
    await ensureTeamsSeeded()
  })
})
