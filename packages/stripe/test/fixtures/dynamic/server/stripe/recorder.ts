import { defineStripeEventHandler } from '../../../../../src/runtime/utils'
import { record } from './record'

export default defineStripeEventHandler(async (event, ctx) => {
  // The request's account is the account that sent the event.
  const { account } = await useStripeAccount(ctx.event)
  if (account.id !== ctx.account.id) throw new Error(`Account mismatch: ${account.id} != ${ctx.account.id}`)
  record({ type: event.type, id: event.id, account: ctx.account.id, userId: ctx.userId })
})
