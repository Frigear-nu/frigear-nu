import { defineConfig } from 'vitest/config'

// Unit tests of the app's pure logic (no Nuxt, no device): the pairing QR, the outbox loop.
export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
  },
})
