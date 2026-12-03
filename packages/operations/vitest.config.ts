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
    // The database-backed suite runs the fixture in dev mode: page renders compile on their first request and users
    // register with password hashing, so a test making many first-time calls can pass vitest's 5s default on a busy
    // CI runner (turbo runs four packages at once there).
    testTimeout: 30_000,
  },
})
