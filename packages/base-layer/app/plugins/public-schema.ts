import type { ComputedRef } from 'vue'

// FAQ components can finish fetching during SSR. Read their nodes once every component has rendered.
export default defineNuxtPlugin((app) => {
  app.vueApp.provide('frigear:publicSchema', (nodes: ComputedRef<Record<string, unknown>[]>) => {
    if (import.meta.server) {
      app.hook('app:rendered', () => {
        app.runWithContext(() => useSchemaOrg(nodes.value))
      })
    } else {
      useSchemaOrg(nodes)
    }
  })
})
