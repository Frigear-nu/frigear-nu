import { createResolver, defineNuxtModule } from '@nuxt/kit'
import { registerStripeAccountResolver, registerStripeEventHandler } from '../../../../src/runtime/utils'

export default defineNuxtModule({
  meta: { name: 'fixture-stripe-accounts' },
  setup(_options, nuxt) {
    const resolver = createResolver(import.meta.url)
    registerStripeAccountResolver(nuxt, { file: resolver.resolve('../server/stripe/accounts') })
    registerStripeEventHandler(nuxt, { events: '*', handler: resolver.resolve('../server/stripe/recorder') })
  },
})
