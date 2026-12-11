import { createResolver, defineNuxtModule } from '@nuxt/kit'
import { registerSlackHandler } from '../../../../src/runtime/utils'

// A module adding a handler file from outside the host's `server/slack/`.
export default defineNuxtModule({
  meta: { name: 'fixture-slack-handlers' },
  // A scope its own code needs, merged into the host's `slack.manifest.scopes`.
  moduleDependencies: {
    '@frigear-nu/slack': { optional: true, defaults: { manifest: { scopes: ['reactions:write'] } } },
  },
  setup(_options, nuxt) {
    const resolver = createResolver(import.meta.url)
    registerSlackHandler(nuxt, { kind: 'command', file: resolver.resolve('../handlers/remind') })
    registerSlackHandler(nuxt, { kind: 'assistant', file: resolver.resolve('../handlers/assistant') })
  },
})
