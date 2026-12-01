// The test gatherings answer `campaigns:owner:resolve`, as an owner module would for its records.
export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('campaigns:owner:resolve', (ctx) => {
    if (ctx.type !== 'gathering') return
    const gathering = campaignsTestGatherings.get(ctx.id)
    if (!gathering) return
    ctx.owner = {
      name: gathering.name,
      url: `/gatherings/${gathering.id}`,
      anchors: { startsAt: gathering.startsAt },
      variables: { name: gathering.name, startsAt: gathering.startsAt, url: `https://gatherings.test/g/${gathering.id}` },
      live: gathering.live,
      timeZone: 'Europe/Copenhagen',
    }
  })
})
