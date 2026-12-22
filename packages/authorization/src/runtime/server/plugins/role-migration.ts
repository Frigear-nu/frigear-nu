import { checkStoredAuthorizationRoles, ensureAuthorizationRoleMigration } from '../utils/authorization-roles'

// Copies `users.role` into `authorization_user_roles` once (`runAuthorizationRoleMigration`). It runs on the first
// request rather than at startup, so NuxtHub has applied the migrations by then. No request waits for it here: the role
// provider does, before it reads or stores a role, so a page without a signed-in user is not held up by a fresh worker.
// Never while prerendering: there is no database binding then, and the prerendered pages hold no roles. A request
// that finds no database leaves the migration for the next one (`ensureAuthorizationRoleMigration`).
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.prerender) return
  nitroApp.hooks.hook('request', (event) => {
    if (getRequestHeader(event, 'x-nitro-prerender')) return
    event.waitUntil(ensureAuthorizationRoleMigration().then(checkStoredAuthorizationRoles))
  })
})
