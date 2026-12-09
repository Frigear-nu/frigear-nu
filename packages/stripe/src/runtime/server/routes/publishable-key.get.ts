// Dynamic accounts mode only: the publishable key (`pk_...`) of the request's Stripe account, for Stripe.js. Static
// mode has it in public runtime config (`runtimeConfig.public.stripe.publishableKey`). Publishable keys are public.
export default defineEventHandler(async (event) => {
  return { publishableKey: await getStripePublishableKey(event) }
})
