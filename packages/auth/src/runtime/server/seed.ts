import { schema } from '@nuxthub/db'
import { defineSeed } from '@frigear-nu/module-kit/seed'
import { authSeedPassword } from './seed-password'
import type { AuthSeedPassword } from './seed-password'

declare module '@frigear-nu/module-kit/seed' {
  interface SeedServices {
    auth: {
      /** The shared password and whether it was derived from `NUXT_APP_SECRET` (show it once, never log it). */
      password: () => Promise<AuthSeedPassword>
      /** The shared password hashed once with auth's `hashPassword`, cached for the run. */
      passwordHash: () => Promise<string>
    }
  }
}

// Sign-in for the seeded people: every user of the users seed gets the one shared password (hashed once, with the
// app's own scrypt settings) and a verified email address. The columns are auth's extension of `users`, written in
// the users step; the hash runs only in that step. Auth's own tables (tokens, passkeys, links) stay empty.
export default defineSeed({
  name: 'auth',
  dependsOn: ['users'],
  tables: [],
  skip: ['auth_user_tokens', 'user_credentials', 'password_resets', 'magic_links', 'auth_oauth_tokens', 'auth_frigear_handoffs'],
  services: () => {
    let password: Promise<AuthSeedPassword> | undefined
    let hash: Promise<string> | undefined
    const resolvePassword = () => password ??= authSeedPassword()
    return {
      password: resolvePassword,
      passwordHash: () => hash ??= resolvePassword().then(({ password }) => hashPassword(password)),
    }
  },
  async plan(ctx) {
    const hash = ctx.isWriting('users') ? await ctx.services.auth.passwordHash() : null
    ctx.decorate(schema.users, row => ({ password: hash, emailVerifiedAt: row.createdAt ?? ctx.now }))
  },
})
