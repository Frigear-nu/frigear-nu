import { createResolver, defineNuxtModule } from '@nuxt/kit'
import { registerStripeAccountResolver } from '@frigear-nu/stripe/utils'

export default defineNuxtModule({
  meta: { name: 'fixture-stripe-accounts' },
  setup(_options, nuxt) {
    registerStripeAccountResolver(nuxt, { file: createResolver(import.meta.url).resolve('../server/stripe/accounts') })
  },
})
