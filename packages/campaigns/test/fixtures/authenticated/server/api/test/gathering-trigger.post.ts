// Test-only: something happened to a gathering for some users (`campaignsTrigger`), as the owner's hook would say.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ id: string, key: string, userIds: number[] }>(event)
  return { reached: await campaignsTrigger('gathering', body.id, body.key, { userIds: body.userIds }) }
})
