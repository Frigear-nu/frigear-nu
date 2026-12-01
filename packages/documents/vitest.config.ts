import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // The database-backed suite runs the fixture in dev mode and registers users with password hashing, so a test making
    // many first-time calls can pass vitest's 5s default on a busy CI runner.
    testTimeout: 30_000,
  },
})
