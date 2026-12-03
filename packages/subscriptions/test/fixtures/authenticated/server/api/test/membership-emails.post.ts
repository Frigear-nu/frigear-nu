import { getMembershipStatusEmails } from '../../plugins/fake-stripe'

export default defineEventHandler(async (event) => {
  const { now } = await readBody<{ now?: string }>(event)
  if (now) await runTask('subscriptions:manual-membership-ended', { payload: { now } })
  return getMembershipStatusEmails()
})
