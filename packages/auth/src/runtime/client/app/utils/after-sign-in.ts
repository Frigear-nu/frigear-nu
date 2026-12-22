import type { CallbackResult } from '../../core/types'
import { safeReturnTo } from '../../utils'

/** The part of the app's router this needs. */
interface GuardedRouter {
  beforeEach: (guard: () => void) => () => void
}

/**
 * Completes a native sign-in, then opens the page the sign-in started from, else `afterLogin`.
 *
 * An app can also navigate by itself as soon as the user is signed in (a start page that watches `loggedIn`). That
 * navigation wins over the `afterLogin` default: a second one would cancel it, and when `afterLogin` is the page the
 * app is on (`/`) nothing would open at all, with the user signed in but still on the sign-in page.
 */
export async function completeSignIn(router: GuardedRouter, options: {
  complete: () => Promise<CallbackResult>
  navigate: (path: string) => unknown
  afterLogin: string
}): Promise<void> {
  let navigated = false
  // Runs after Nuxt's route middleware. While that still runs, `navigateTo` does nothing on its own.
  const stop = router.beforeEach(() => {
    navigated = true
  })
  try {
    const returnTo = safeReturnTo((await options.complete()).returnTo)
    // Lets a navigation that the signed-in state just triggered reach the guards.
    await new Promise(resolve => setTimeout(resolve))
    if (returnTo) await options.navigate(returnTo)
    else if (!navigated) await options.navigate(options.afterLogin)
  }
  finally {
    stop()
  }
}
