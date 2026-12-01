// Who this app is: the one place to rename it. `nuxt.config.ts` reads it, and so does the website that registers its
// OAuth client (`apps/website/nuxt.config.ts`, client `sysgear`). Plain values only: Node loads this file together with
// the config, so it must not import from Nuxt or the app.

/**
 * Reverse-DNS app id: the Android application id. Lowercased it is also the URL scheme of the
 * OAuth redirect. After changing it, delete `ios/` and `android/` and run `pnpm sysgear:native` again (and move the
 * Kotlin sources of the SMS gateway to the new package folder).
 */
export const appId = 'nu.frigear.sysgear'

/**
 * The iOS bundle id, also the APNs topic of its push. Not `appId`: that id is taken by another Apple team, so the
 * Frigear team signs the iOS app as `.v1`. The URL scheme stays `appId`. Keep `PRODUCT_BUNDLE_IDENTIFIER` of the App
 * target in `ios/App/App.xcodeproj` in step.
 */
export const iosBundleId = 'nu.frigear.sysgear.v1'

/** The name under the home screen icon and the fallback page title. */
export const appName = 'Frigear Sysgear'

/**
 * The OAuth `client_id`, used only for "Sign in as admin" (pairing a phone, unlocking its settings). The website has a
 * public client with this id. Release builds set the production id with NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID.
 */
export const clientId = 'sysgear'

/** Path of the sign-in callback page, in the app and in both redirect URIs. */
export const callbackPath = '/auth/callback'

/** Port of `pnpm dev:sysgear` (a desktop browser). The dev redirect URI uses it; keep the `dev` script in step. */
export const devPort = 3002

/**
 * The admin signs in only to pair the phone or unlock its settings: `sms-pair` stands for `sms:pair`, which only admins
 * hold. The app signs the admin out (and revokes the token) right after.
 */
export const scopes = ['openid', 'sms-pair']

/** The redirect URI of the iOS and Android app, `<scheme>:<callbackPath>`. Register it at the issuer. */
export const nativeRedirectUri = `${appId.toLowerCase().replaceAll('_', '-')}:${callbackPath}`

/** The redirect URI of `pnpm dev:sysgear` in a desktop browser. Register it at the issuer for development only. */
export const devRedirectUri = `http://localhost:${devPort}${callbackPath}`
