import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    // `@nuxthub/db` exists only in a Nuxt build: unit tests of the seed get the module's own tables instead.
    alias: {
      '@nuxthub/db': fileURLToPath(new URL('./test/unit/stubs/nuxthub-db.ts', import.meta.url)),
    },
  },
  test: {
    // The database-backed tests register users (password hashing) against a served fixture, which can pass vitest's
    // 5s default on a busy CI runner.
    testTimeout: 30_000,
  },
})
