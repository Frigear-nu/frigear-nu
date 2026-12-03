import { getCardExpiryEmails, setListedSubscriptions } from '../../plugins/fake-stripe'

export default defineEventHandler(async (event) => {
  const { now, subscriptions } = await readBody<{ now: string, subscriptions: Parameters<typeof setListedSubscriptions>[0] }>(event)
  setListedSubscriptions(subscriptions)
  const { result } = await runTask('subscriptions:card-expiry', { payload: { now } })
  return { result, emails: getCardExpiryEmails() }
})
