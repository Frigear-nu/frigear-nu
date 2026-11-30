// "Sign in as admin": the admin signs in at the website (`@frigear-nu/auth` client mode, PKCE, client `sysgear`, scope
// `sms-pair`) only to pair this phone or to unlock its settings. The app uses the access token for that one call and
// then signs the admin out, which revokes the refresh token at the website and forgets the tokens on the phone.

export type AdminIntent = 'pair' | 'unlock'

export function useAdminSignIn() {
  const auth = useAuth()
  const config = useRuntimeConfig().public.authentication?.client as { apiBase?: string, issuer?: string } | undefined

  /** The website the admin signs in at and pairs with. */
  const server = computed(() => (config?.apiBase || config?.issuer || '').replace(/\/+$/, ''))

  /** Opens the sign-in. It comes back to `returnTo` with `?admin=<intent>`, where the page finishes with `run`. */
  async function start(intent: AdminIntent, returnTo: string, params: Record<string, string> = {}) {
    // A stray session (an earlier sign-in that did not finish) goes first: the admin must sign in now, in person.
    if (auth.authenticated.value) await auth.logout({ redirect: false }).catch(() => undefined)
    const query = new URLSearchParams({ ...params, admin: intent }).toString()
    await auth.login({ returnTo: `${returnTo}?${query}`, params: { prompt: 'login' } })
  }

  /**
   * Runs `fn` with the admin's access token, then signs the admin out whatever happened. Rejects when nobody signed
   * in (the sign-in was cancelled).
   */
  async function run<T>(fn: (accessToken: string, server: string) => Promise<T>): Promise<T> {
    try {
      const accessToken = await auth.getAccessToken()
      if (!accessToken) throw new Error('not_signed_in')
      return await fn(accessToken, server.value)
    }
    finally {
      await forget()
    }
  }

  /** Signs out an admin session that is still there (revokes it at the website). */
  async function forget() {
    if (auth.status.value === 'signed-in') await auth.logout({ redirect: false }).catch(() => undefined)
  }

  return { server, start, run, forget }
}
