// Test-only: creates or changes a gathering (the test owner) and tells campaigns, as the owner's update hook would.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ id: string, name?: string, startsAt?: string | null, live?: boolean, guests?: number[], now?: string }>(event)
  const previous = campaignsTestGatherings.get(body.id)
  campaignsTestGatherings.set(body.id, {
    id: body.id,
    name: body.name ?? previous?.name ?? body.id,
    startsAt: body.startsAt === undefined ? previous?.startsAt ?? null : body.startsAt,
    live: body.live ?? previous?.live ?? true,
    guests: body.guests ?? previous?.guests ?? [],
  })
  const changed = await campaignsOwnerChanged('gathering', body.id, { now: body.now ? new Date(body.now) : undefined })
  return { changed }
})
