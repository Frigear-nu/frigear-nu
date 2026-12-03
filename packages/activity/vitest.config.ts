import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    // The app's action catalogue (`#recorded-actions`) is generated at build time; unit tests use a small stand-in.
    alias: { '#recorded-actions': fileURLToPath(new URL('./test/unit/recorded-actions.ts', import.meta.url)) },
  },
})
