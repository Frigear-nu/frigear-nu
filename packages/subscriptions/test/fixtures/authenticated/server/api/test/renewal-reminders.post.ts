import { getRenewalReminderEmails } from '../../plugins/fake-stripe'

export default defineEventHandler(async (event) => {
  const { now } = await readBody<{ now: string }>(event)
  const { result } = await runTask('subscriptions:renewal-reminders', { payload: { now } })
  return { result, emails: getRenewalReminderEmails() }
})
