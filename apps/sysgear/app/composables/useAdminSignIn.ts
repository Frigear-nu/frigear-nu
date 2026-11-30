// "Sign in as admin": the admin signs in at the website (`@frigear-nu/auth` client mode, PKCE, client `sysgear`, scope
// `sms-pair`, `prompt=login`, in a private browser session) only to pair this phone or to unlock its settings. The app
// uses the access token for that one call and then signs the admin out, which revokes the refresh token at the website
// and forgets the tokens on the phone.

export type AdminIntent = 'pair' | 'unlock'

/** The sign-in sheet may stay open this long; then the page stops waiting and says so. */
const SIGN_IN_TIMEOUT_MS = 5 * 60_000
/** The one call made with the admin's token (pair, unlock code). */
const CALL_TIMEOUT_MS = 30_000

export class AdminSignInError extends Error {
  constructor(public reason: 'cancelled' | 'failed' | 'timeout' | 'not_signed_in') {
    super(reason)
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AdminSignInError('timeout')), ms)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

export function useAdminSignIn() {
  const auth = useAuth()
  const route = useRoute()
  const config = useRuntimeConfig().public.authentication?.client as { apiBase?: string, issuer?: string } | undefined

  /** The website the admin signs in at and pairs with. */
  const server = computed(() => (config?.apiBase || config?.issuer || '').replace(/\/+$/, ''))

  /** Signs out an admin session that is still there (revokes it at the website). */
  async function forget() {
    if (auth.status.value === 'signed-in') await auth.logout({ redirect: false }).catch(() => undefined)
  }

  /**
   * Opens the sign-in. It comes back to `returnTo?admin=<intent>` (or `?error=sign-in` when it could not complete),
   * where `onReturn` finishes. Resolves once the sheet is open.
   */
  async function start(intent: AdminIntent, returnTo: string, params: Record<string, string> = {}) {
    // A stray session (an earlier sign-in that did not finish) goes first: the admin must sign in now, in person.
    await forget()
    const query = new URLSearchParams({ ...params, admin: intent }).toString()
    await auth.login({ returnTo: `${returnTo}?${query}` })
  }

  /**
   * Runs `fn` with the admin's access token, then signs the admin out whatever happened. Rejects when nobody signed
   * in, or when the call takes longer than 30 seconds.
   */
  async function run<T>(fn: (accessToken: string, server: string) => Promise<T>): Promise<T> {
    try {
      console.info('[sysgear] admin sign-in: getting the access token')
      const accessToken = await withTimeout(auth.getAccessToken(), CALL_TIMEOUT_MS)
      console.info('[sysgear] admin sign-in: access token', accessToken ? 'present' : 'missing')
      if (!accessToken) throw new AdminSignInError('not_signed_in')
      return await withTimeout(fn(accessToken, server.value), CALL_TIMEOUT_MS)
    }
    finally {
      await forget()
    }
  }

  /**
   * For the page that started a sign-in: `busy` is on while the sheet is open, and turns off with an error when it
   * is closed, fails or times out; `finish` runs when the sign-in came back (`?admin=<intent>`), also when the page was
   * already open (the route changes, the page is not mounted again).
   */
  function onReturn(intent: AdminIntent, options: { finish: () => Promise<void>, failed: (error: AdminSignInError) => void }) {
    const busy = ref(false)
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      busy.value = false
      clearTimeout(timer)
    }

    async function begin(returnTo: string, params: Record<string, string> = {}) {
      busy.value = true
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (!busy.value) return
        stop()
        options.failed(new AdminSignInError('timeout'))
      }, SIGN_IN_TIMEOUT_MS)
      try {
        await start(intent, returnTo, params)
      }
      catch {
        stop()
        options.failed(new AdminSignInError('failed'))
      }
    }

    // The sheet closed without coming back (cancelled): `signingIn` goes off and no `?admin=` arrives.
    watch(() => auth.signingIn.value, (signingIn) => {
      console.info('[sysgear] admin sign-in: signingIn', signingIn)
      if (signingIn || !busy.value) return
      setTimeout(() => {
        if (busy.value && route.query.admin !== intent) {
          stop()
          options.failed(new AdminSignInError('cancelled'))
        }
      }, 1500)
    })

    watch(() => [route.query.admin, route.query.error], async ([admin, error]) => {
      if (admin || error) console.info('[sysgear] admin sign-in: came back', { admin, error })
      if (error === 'sign-in') {
        stop()
        await forget()
        options.failed(new AdminSignInError('failed'))
        await navigateTo({ path: route.path }, { replace: true })
        return
      }
      if (admin !== intent) return
      busy.value = true
      try {
        await options.finish()
      }
      finally {
        stop()
      }
    }, { immediate: true })

    onBeforeUnmount(() => clearTimeout(timer))
    return { busy: readonly(busy), begin }
  }

  return { server, start, run, forget, onReturn }
}
