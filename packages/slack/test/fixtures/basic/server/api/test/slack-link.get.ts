// Test-only: the stored link of a Slack user, through the public helper.
export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  return { link: await getSlackUserLink(String(query.user), String(query.team)) }
})
