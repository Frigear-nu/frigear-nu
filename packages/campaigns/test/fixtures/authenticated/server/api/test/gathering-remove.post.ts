// Test-only: a gathering is deleted (`campaignsOwnerRemoved`), as the owner's delete hook would say.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ id: string }>(event)
  campaignsTestGatherings.delete(body.id)
  return { changed: await campaignsOwnerRemoved('gathering', body.id) }
})
