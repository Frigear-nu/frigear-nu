import { defineSmsProvider } from '../utils'

// The provider of paired phones. Routing queues a message for a phone's line itself (the phone claims it over
// `/api/sms/device/*`), so `send` is only reached by a direct call: the message waits for the phone either way.
export default defineSmsProvider({
  send: () => ({ queued: true }),
})
