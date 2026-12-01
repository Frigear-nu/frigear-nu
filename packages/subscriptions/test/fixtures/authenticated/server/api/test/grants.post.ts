import type { Grant } from '@frigear-nu/auth/grants'

// The `plan` grant kind through auth's grant list helpers: whether a user matches the list, who it stands for, and
// (with `validate: true`) whether the list may be stored (a 400 when not).
export default defineEventHandler(async (event) => {
  const body = await readBody<{ userId: number, grants: Grant[], validate?: boolean }>(event)
  if (body.validate) await grantsValidate(event, body.grants)
  return {
    matches: await grantsMatch(event, { id: body.userId }, body.grants),
    members: await grantsMembers(event, body.grants),
  }
})
