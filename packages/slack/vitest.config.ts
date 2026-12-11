import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const stub = (name: string) => fileURLToPath(new URL(`./test/unit/stubs/${name}.ts`, import.meta.url))

export default defineConfig({
  resolve: {
    // The module's virtual modules, for unit tests of the server routes (the e2e fixture gets the real ones).
    alias: {
      '#slack/handlers': stub('handlers'),
      '#slack/links': stub('links'),
      '#slack/auth': stub('auth'),
    },
  },
  test: {
    // The e2e suite boots a database-backed fixture in dev mode: its first requests compile the server, which can pass
    // vitest's 5s default on a busy CI runner.
    testTimeout: 30_000,
  },
})
