import { defineNuxtPlugin, navigateTo, useRouter } from '#imports'
import { listenForCallbacks } from '../../capacitor/adapters'
import { listenForDeepLinkCallbacks } from '../../tauri/adapters'
import { mapUser, userinfo } from '#auth/client-user'
import { completeSignIn } from '../utils/after-sign-in'
import { createSessionMapper, setSessionMapper } from '../utils/session'
import type { SessionMapperOptions } from '../utils/session'
import { OAuthSessionError } from '../../core/errors'
import { useAuthApiOf } from '../utils/api'
import { withRoutedApi, withSameOriginToken } from '../../utils/api'
import { handleUnauthorized } from '../utils/unauthorized'
import { getAuthClientRuntime, useAuthClientConfig } from '../utils/runtime'
import { useAuthClientState } from '../utils/state'

/** `getLaunchUrl()` returns the cold-start URL for the whole process, also after a webview reload. */
const LAUNCH_URL_KEY = 'auth-client:launch-url'

// Restores the signed-in state before any route middleware runs, keeps it in sync (refreshes, other tabs, the server
// ending the session) and, inside a native app, completes sign-ins from the redirect the OS hands the app.
export default defineNuxtPlugin({
  name: 'auth-client',
  async setup(nuxtApp) {
    const state = useAuthClientState()
    const router = useRouter()
    const config = useAuthClientConfig()

    let runtime
    try {
      runtime = await getAuthClientRuntime(value => (state.signingIn.value = value))
    }
    catch (error) {
      console.error('[@frigear-nu/auth] The OAuth client is not configured:', error)
      state.status.value = 'signed-out'
      return
    }
    const { client } = runtime
    // Resource mode: the app's own server takes the issuer's token instead of a cookie, so every request to it (`$fetch`,
    // `useFetch`, the pages of other modules too) carries it. Installed before any other plugin fetches. The issuer's own
    // requests (token refresh) never wait on a token.
    if (runtime.ownOrigin) {
      const issuerOrigin = URL.canParse(runtime.rewriteUrl(config.issuer)) ? new URL(runtime.rewriteUrl(config.issuer)).origin : undefined
      globalThis.fetch = withSameOriginToken(globalThis.fetch.bind(globalThis), {
        origin: runtime.ownOrigin,
        getAccessToken: () => client.getAccessToken(),
        skip: url => url.origin === issuerOrigin,
      })
    }
    // `routeApi`: no server of its own, so the app's `/api/` requests (`$fetch`, `useFetch`, the pages of other modules)
    // go to `apiBase` with the token, as `$api` sends it.
    else if (config.routeApi) {
      globalThis.fetch = withRoutedApi(globalThis.fetch.bind(globalThis), {
        page: window.location.href,
        apiBase: runtime.apiBase,
        client,
        attachTo: runtime.apiAttachTo,
        onUnauthorized: () => handleUnauthorized(nuxtApp, client, config),
      })
    }
    // A refused token was already handled (`onUnauthorized`); anything else is logged.
    const report = (error: unknown) => {
      if (!(error instanceof OAuthSessionError) && (error as { statusCode?: number })?.statusCode !== 401) console.error('[@frigear-nu/auth] Mapping the signed-in user failed:', error)
    }
    const mapper = createSessionMapper({
      state,
      hooks: nuxtApp,
      client,
      expected: runtime.identity,
      mapUser,
      userinfo,
      // The same `$api` the next plugin provides, usable already by the mapping of a restored session.
      api: useAuthApiOf(nuxtApp) as SessionMapperOptions['api'],
      onUnauthorized: () => handleUnauthorized(nuxtApp, client, config),
      // In the background a mapping error is logged; `useUserSession().fetch()` rejects with it.
      onError: report,
    })
    setSessionMapper(nuxtApp, mapper)
    const apply = (tokens: Parameters<typeof mapper.apply>[0]) => mapper.apply(tokens)

    // A restored session is not a sign-in: no `auth:signed-in`.
    await apply(await client.getTokens().catch(() => null))

    client.onChange((event) => {
      if (event.type === 'refresh-failed') {
        void nuxtApp.callHook('auth:refresh-failed', { error: event.error })
        return
      }
      // `auth:signed-in` gets the mapped user (the claims mapping when mapping failed), only while this sign-in is
      // still the current one.
      // A new sign-in always maps again (new consent may unlock more userinfo).
      const signedIn = event.type === 'signed-in'
      void mapper.apply(event.tokens, { wait: signedIn, force: signedIn }).then((sessionId) => {
        const { session } = state
        if (event.type === 'signed-in' && sessionId && session.value?.id === sessionId && session.value.user && state.claims.value) {
          void nuxtApp.callHook('auth:signed-in', { user: session.value.user, claims: state.claims.value })
        }
      }, report)
      if (event.type === 'signed-out') void nuxtApp.callHook('auth:signed-out', { reason: event.reason })
    })

    // Another tab signed in, refreshed or signed out (localStorage only fires this in the other tabs).
    if (!runtime.native) {
      window.addEventListener('storage', (event) => {
        if (event.key === runtime.tokensKey || event.key === null) void client.getTokens().then(apply, () => apply(null))
      })
    }

    const failed = () => nuxtApp.runWithContext(() => navigateTo({ path: config.redirect.login, query: { error: 'sign-in' } }))
    const onCallback = async (url: string) => {
      const matches = await client.matchesPendingAuthorization(url).catch((error) => {
        console.error('[@frigear-nu/auth] Reading the started sign-in failed:', error)
        return false
      })
      if (!matches) {
        // Expired, replayed or forged. A signed-out user is told, so it does not look as if nothing happened; the
        // browser stays open and the real sign-in, if there is one, can still complete.
        console.warn('[@frigear-nu/auth] Ignored a sign-in redirect that answers no started sign-in.')
        runtime.flow.abandon()
        if (state.status.value !== 'signed-in') await failed()
        return
      }
      try {
        await completeSignIn(router, {
          complete: () => runtime.flow.complete(url),
          navigate: path => nuxtApp.runWithContext(() => navigateTo(path, { replace: true })),
          afterLogin: config.redirect.afterLogin,
        })
      }
      catch (error) {
        console.error('[@frigear-nu/auth] Sign-in failed:', error)
        await failed()
      }
    }
    const launchUrlStore = {
      get: () => {
        try {
          return globalThis.sessionStorage.getItem(LAUNCH_URL_KEY)
        }
        catch {
          return null
        }
      },
      set: (url: string) => {
        try {
          globalThis.sessionStorage.setItem(LAUNCH_URL_KEY, url)
        }
        catch {
          // Not available: the pending check still makes a replay harmless.
        }
      },
    }

    if (runtime.native && runtime.app) {
      await listenForCallbacks(runtime.app, {
        isCallbackUrl: url => client.isCallbackUrl(url),
        onCallback,
        launchUrlStore,
        // Back in the foreground: refresh a token that expired in the background before the first request needs it.
        onResume: async () => {
          if (state.status.value === 'signed-in') await client.getAccessToken().catch(() => null)
        },
      })
    }
    else if (runtime.native && runtime.deepLink) {
      // Tauri: the system browser hands the redirect to the app as a deep link; the browser keeps the focus.
      await listenForDeepLinkCallbacks(runtime.deepLink, {
        isCallbackUrl: url => client.isCallbackUrl(url),
        onCallback,
        launchUrlStore,
        focus: runtime.focusWindow ?? undefined,
      })
    }
  },
})
