// Test-only: runs the `audit:prune` task once (`now` as its payload).
export default defineEventHandler(async (event) => {
  const body = await readBody<{ now?: string } | undefined>(event)
  return runTask('audit:prune', { payload: { ...body } })
})
