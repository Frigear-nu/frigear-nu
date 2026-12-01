import { registerPlugin } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'
import { appId } from '../../identity'

// Stands in for `@capacitor/browser` (`alias` in nuxt.config.ts), which `@frigear-nu/auth` opens the sign-in with. The
// phone is shared, so "Sign in as admin" must leave no website session behind: the app's own plugin opens it in a
// private session that keeps no cookies (iOS: an ephemeral ASWebAuthenticationSession; Android: an ephemeral Custom
// Tab, or a WebView whose cookies are cleared before and after). The redirect still arrives as a deep link.

interface AuthBrowserPlugin {
  authOpen: (options: { url: string, callbackScheme: string }) => Promise<void>
  authClose: () => Promise<void>
  addListener: (eventName: 'browserFinished', listener: () => void) => Promise<PluginListenerHandle>
}

const native = registerPlugin<AuthBrowserPlugin>('SysgearSms')
const callbackScheme = appId.toLowerCase().replaceAll('_', '-')

/** The parts of `@capacitor/browser` that `@frigear-nu/auth` uses. */
export const Browser = {
  open: (options: { url: string }) => native.authOpen({ url: options.url, callbackScheme }),
  close: () => native.authClose(),
  addListener: (eventName: 'browserFinished', listener: () => void) => native.addListener(eventName, listener),
}
