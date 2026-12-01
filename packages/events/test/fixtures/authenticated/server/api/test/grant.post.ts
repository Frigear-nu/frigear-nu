// Test-only: the `event` grant kind through auth's registry: its members as a task lists them (no request), whether
// `userId` matches, and whether the list validates.
export default defineEventHandler(async (event) => {
  const { grants, userId } = await readBody<{ grants: Array<{ kind: string } & Record<string, unknown>>, userId?: number }>(event)
  const members = (await grantsMembers(null, grants)).map(Number).sort((a, b) => a - b)
  const matches = userId === undefined ? null : await grantsMatch(event, { id: userId }, grants)
  let invalid: string | null = null
  try {
    await grantsValidate(event, grants)
  }
  catch (error) {
    invalid = JSON.stringify((error as { data?: unknown }).data ?? String(error))
  }
  return { members, matches, invalid }
})
