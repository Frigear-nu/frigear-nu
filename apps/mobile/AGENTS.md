# AGENTS.md - `apps/mobile`

The **Frigear app** (iOS and Android): a static Nuxt 4 SPA (`ssr: false`, `nuxt generate` → `.output/public`) on
`@frigear-nu/mobile`, wrapped in native projects by Capacitor. It runs the website's feature modules (Dashboard, Crew,
Shifts, Help Center, Account) client only: their `/api/` calls go to the website with the access token
(`authentication.client.routeApi`), and what the app has no page for opens on the website in the in-app browser
(`mobile.host`). Users sign in at the website with `@frigear-nu/auth` in client mode (OAuth client `mobile`, registered
in `apps/website/nuxt.config.ts`). Run every command from the repository root (`pnpm --filter ./apps/mobile <command>`,
or the root `mobile:*` scripts), never from this folder. Docs: `apps/docs/content/3.modules/7.interface/5.mobile/`.

## Layout

```
identity.ts                     app id (nu.frigear.app.v1), name, OAuth client id, callback path, dev port, scopes
nuxt.config.ts                  modules, tabs (`mobile.tabs`), host, splash, sign-in and guards (`routeRules`)
.env.example                    the website the app signs in at and calls (issuer and API base)
app/pages/index.vue             signed out: the start screen (photo, sign in, create account, events, contact form in a slideover),
                                always dark, without a layout; signed in: Home tab
app/composables/useSignedInTarget.ts     where a signed-in visitor of the start screen goes (`?redirect=`, else the Home tab)
app/components/home/            the start screen's events (also on the Home tab)
app/components/Mobile/SplashScreen.vue   the splash screen (full logo)
app/components/AccountSignOut.vue        sign-out on the Account overview (modules/account-sign-out.ts adds it)
app/pages/wallet/               the Wallet tab: index (Frigear ID, tickets, wristbands, Scan button), tickets/[id] (the
                                QR for the door), scan/index (one big square tile per scan mode), scan/[mode] (one
                                mode per screen, one step and one primary button at a time), wristband (add your own
                                festival wristband)
app/components/wallet/          the Wallet's parts: FrigearIdCard, WalletTickets, TicketRow, WalletWristbands,
                                ScanCamera, ScanCheck (the code-checking modes), ScanResult (the full-width verdict),
                                ScanAction (the scanner's big buttons), WristbandChip (reads a band's NFC chip),
                                WristbandOperation (the station's operation), WristbandPairing (the station's 3-step
                                wizard), WristbandOwner ("Whose band?")
app/composables/useScan*.ts     the scan modes the user may use (`can()`), and the website call and verdict of each
app/composables/useWristband*.ts  adds the user's own wristband (Register) or pairs one at a station (Pairing) on the
                                website, and the verdict
shared/types/frigear-id.ts      a copy of the website's Frigear ID API types (apps/website/shared/types): keep in step
app/plugins/splash.client.ts    holds the splash screen while the sign-in state is unknown
i18n/locales/{da,en}.json       the app's own strings (Danish default, English under /en, as the website)
assets/                         icon and splash sources; `pnpm mobile:assets` writes the native icons and splash
ios/, android/                  native projects (`pnpm mobile:native`), committed
```

- Start: nothing on the first screen waits for the network. The splash screen has no minimum time, the start screen's
  events load behind skeletons, and a signed-in user goes to Home without rendering the start screen.
- Bars: native on iPhone; `@frigear-nu/mobile`'s header, tab bar and (from 1024 px) sidebar on iPad, Mac and Android.
- Tabs: Home (`@frigear-nu/dashboard`), Crew (`@frigear-nu/crew`), Wallet, Help (`@frigear-nu/help-center`) and Account
  (Wallet and Account are this app's). Shifts' own tab is left out (`{ id: 'shifts', enabled: false }`); its pages open
  from Home and Crew.
- Wallet: the user's Frigear ID (`GET /api/account/id-code`, a QR code renewed every `expiresIn` seconds) and tickets
  (`GET /api/events/me/tickets`). `@frigear-nu/events` is a dependency for its `eventsApi` and types only, not a module:
  it is not client-only aware yet (hard `@nuxthub/core`, Stripe, payments and MCP dependencies). The Scan button and
  the scanner's modes follow `can()`: Frigear ID (`frigear-id:verify`, crew), ticket (`events:manage`), shift
  (`shifts:checkin`) and wristband (`operation-wristbands:pii` and `frigear-id:verify`, coordinators and up). On a device the camera is the native scanner of `@capacitor/barcode-scanner` (one code per
  tap, Swift Package Manager support); in a browser it is shifts' `ShiftQrScanner` (`vue-qrcode-reader`).
- Wristbands: the Wallet lists the user's festival wristbands (`GET /api/operations/me/wristbands`) and, while a current
  operation they take part in has none of theirs (`GET .../me/wristbands/register`), offers "Add wristband"
  (`/wallet/wristband`): the operation (picked for them when there is one), the chip's UID, required (`useNfc()` of
  `@frigear-nu/mobile`, `@capgo/capacitor-nfc`, `mobile.nfc` in nuxt.config), then the number written on the back of
  the band (there is no barcode). A phone that cannot read NFC gets no form: staff pair the band. Staff do that in the
  scanner's wristband mode (`/wallet/scan/wristband`, `WalletWristbandPairing`, one step per screen): pick the operation (`GET /api/admin/operations/wristband-operations`,
  remembered in `localStorage`), scan the person's Frigear ID (`/api/account/id-code/verify`), tap their band (number
  only without NFC), type the number, and `POST /api/admin/operations/:id/wristbands` with the verified user id and
  `source: 'station'`. Clashes show as early as they are known: a band the person wears already on step 1 (the list
  filtered by `userId`; "Replace it", after a confirm, sends `replace: true`), a chip or typed number that is someone's band on step 2 or 3
  (lookup by `nfcUid` or `number`; "Use it anyway", after a confirm, sends `force: true` and that band is revoked). Instead of the QR
  code, staff with `operation-wristbands:pii` may type the person's Frigear ID number (verify), email or name
  (`POST /api/account/id-code/search`, then pick a match); anyone else gets `scan_required` (the Frigear ID mode too).
  The "Whose band?" tile (`/wallet/scan/band-owner`, NFC phones only) looks a tapped chip up
  (`POST /api/admin/operations/:id/wristbands/lookup`): its holder (and who took a band out of use), with Revoke for an active band, or "Not assigned"
  with a button to the station that carries the chip (`?operation=…&chip=…`). `@frigear-nu/operations` is a dependency
  for its `operationsApi` and types only, not a module. A second band or one that is someone else's is refused: staff
  sort it out. The scope is `wristbands`. NFC reads only on a real phone; the App ID needs the NFC Tag Reading
  capability (`ios/App/App/App.entitlements`, added by `pnpm mobile:native`).
- Guards: `'/**': { authenticated: true }` with `/` public. Guests go to `/` (`authorization.redirectTo`), which signs
  them in and sends them back. Guards only decide what the app shows: the website's API decides what is allowed.
- Scopes: the access token carries only the permissions of its scopes, so `identity.ts` asks for what the tabs use. A
  module page that gets `403` from the API usually needs one more scope there.
- `NUXT_PUBLIC_*` values are baked in by `nuxt generate`: rebuild (`pnpm mobile:sync`) after changing `.env`. Release
  builds point at `https://frigear-nu.frigear.workers.dev` and use the client id of the app registered on that website
  (`NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID`), set in the release environment. Never commit that id or a real
  `.env`; `identity.ts` keeps `mobile`, the website's configured client for development.
- For a phone build against production, create `apps/mobile/.env.production` (gitignored by `.env.*`) with the release
  issuer, API base and the production client id, then run `pnpm mobile:ios:prod` (`nuxt generate --dotenv
  .env.production`, `cap sync ios`, opens Xcode):

  ```
  NUXT_PUBLIC_AUTHENTICATION_CLIENT_ISSUER=https://frigear-nu.frigear.workers.dev
  NUXT_PUBLIC_AUTHENTICATION_CLIENT_API_BASE=https://frigear-nu.frigear.workers.dev
  NUXT_PUBLIC_AUTHENTICATION_CLIENT_CLIENT_ID=<the production app's client id>
  ```

  Run `pnpm mobile:sync` (or `mobile:ios`) afterwards to go back to the development build.
- TestFlight: `pnpm mobile:ios:release` (`scripts/ios-release.sh`) builds against `https://frigear-nu.frigear.workers.dev`
  (fixed in the script) with the website's configured client `mobile` (or a client id set in `.env.production` or the
  environment), archives the
  Release configuration and uploads it to App Store Connect (`ios/ExportOptions.plist`, automatic signing, team
  `SG6XDS9GLT`; Xcode must be signed in to an Apple ID of that team). The build number is the UTC time (`yymmddHHMM`)
  unless `BUILD_NUMBER` is set; bump `MARKETING_VERSION` in the Xcode project (or pass `MARKETING_VERSION=`) for a new
  version. `--no-upload` only exports an `.ipa` to `ios/App/build/release/export`. `Info.plist` declares
  `ITSAppUsesNonExemptEncryption = false` (HTTPS only), and `App/PrivacyInfo.xcprivacy` is the app's privacy manifest:
  update both when the app adds its own encryption, tracking or required-reason APIs.
- TestFlight from CI: `.github/workflows/mobile-testflight.yml` runs the same script on every push to main that changes
  the app or a workspace package in its `dependencies` (add new ones to the workflow's `paths`), and from Actions →
  Mobile TestFlight → Run workflow. It signs with an App Store Connect Team key, role Admin (cloud signing needs it):
  secrets `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY_P8` (the whole `.p8` file), variable `APPLE_TEAM_ID`. Without them
  it skips with a warning. It runs on GitHub's `xcode-27` machine with a fixed Xcode version: App Store Connect sets a
  minimum iOS SDK (27 from April 2027), and a major Xcode change should be deliberate.
- Only the TestFlight export is signed with a certificate. The archive is built with `CODE_SIGNING_ALLOWED=NO` and signed
  ad hoc to keep `App.entitlements`: automatic signing there makes every CI run create an Apple Development certificate,
  until the team reaches Apple's limit.
- Home (`dashboard.homeTab.items`) shows only the next shift and the upcoming events (`modules/home-events.ts`, in the
  `dashboard.home` widget area); everything else about crew and shifts is on the Crew tab.
- Capacitor only links the native code of this app's own dependencies: plugins go in `apps/mobile/package.json`.
  `pnpm mobile:doctor` lists missing ones.
- Run `pnpm mobile:sync` after every web change and every install (Swift Package Manager paths point into
  `node_modules`). After changing `appId`, delete `ios/` and `android/` and run `pnpm mobile:native` and
  `pnpm mobile:assets` again.

## Before finishing

From the repository root: `pnpm --filter ./apps/mobile lint`, `pnpm --filter ./apps/mobile typecheck`,
`pnpm --filter ./apps/mobile build`. Never commit `.nuxt/`, `.output/`, `.env` or `capacitor.config.json`.
