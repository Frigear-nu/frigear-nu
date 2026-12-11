import { createResolver, defineNuxtModule } from '@nuxt/kit'
import { registerSlackHandler } from '../../../../src/runtime/utils'

// A module adding a handler file from outside the host's `server/slack/`.
export default defineNuxtModule({
  meta: { name: 'fixture-slack-handlers' },
  setup(_options, nuxt) {
    const resolver = createResolver(import.meta.url)
    registerSlackHandler(nuxt, { kind: 'command', file: resolver.resolve('../handlers/remind') })
  },
})
