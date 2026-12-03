import { ensureFormsManaged, formsManagedConfig } from '../utils/managed'

// Syncs the forms of `forms.managed` (nuxt.config) into the database at startup. Every lookup awaits the same sync, so
// a request that arrives first does not see a stale row either.
export default defineNitroPlugin(() => {
  if (!formsManagedConfig().length) return
  ensureFormsManaged().catch((error) => {
    console.error('[forms] syncing the forms of forms.managed failed:', error)
  })
})
