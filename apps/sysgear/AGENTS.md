# AGENTS.md - `apps/sysgear`

**Frigear Sysgear**: the app of the shared "BA phone" (one per location, passed between crew during a shift), the
crew's tool on that phone. Its first feature is SMS: it is the phone's side of `@frigear-nu/sms` (its `device` provider),
sending the website's queued texts from its SIM cards and posting the texts it receives. More is planned (MDM guided
access, a sign-in to unlock the phone), so keep pairing, the device token and admin unlock usable beyond SMS. A static
Nuxt 4 SPA on `@frigear-nu/mobile` in Capacitor; for SMS, Android is the full gateway and iOS can only assist.
Run every command from the repository root (`pnpm --filter ./apps/sysgear <command>`, or the root `sysgear:*` scripts).
Docs: `apps/docs/content/3.modules/6.communication/7.sms.md` (phones and the Sysgear app).

## Layout

```
identity.ts                     app id (nu.frigear.sysgear; iOS bundle id nu.frigear.sysgear.v1), name, OAuth client id `sysgear`, scopes (openid, sms-pair)
nuxt.config.ts                  modules, tabs (Home, SMS, Settings), auth client mode, `runtimeConfig.public.sysgear`
app/pages/pair.vue              unpaired: scan a pairing QR, or "Sign in as admin" (adds a new phone)
app/pages/index.vue             Home: the phone (name, connection, paired since) and its features, each linking to its page
app/pages/sms/index.vue         SMS: queue, gateway state, per-line last sent / received
app/pages/sms/compose.vue       Write a text with a From line picker (`POST /api/sms/device/send`)
app/composables/usePhoneStatus.ts  heartbeat + gateway refresh every 15 s on the page that shows the status
app/pages/settings/             Settings (locked; admin unlock by QR or sign-in), iOS Shortcuts setup
app/composables/useDevice.ts    the pairing and the `/api/sms/device/*` calls with the device token
app/composables/useGateway.ts   Android native gateway; iOS assisted send (outbox loop + compose sheet)
app/composables/useUnlock.ts    unlock codes: spent by the first change, which proves them
app/composables/useAdminSignIn.ts  admin sign-in for one call, then sign-out (revokes the refresh token)
app/utils/pair-payload.ts       the QR `{ server, code, purpose }` (pure, unit tested)
app/utils/outbox-loop.ts        claim → send → report loop with backoff (pure, unit tested)
app/utils/sysgear-native.ts     the TypeScript side of the app's native plugin `SysgearSms`
android/app/src/main/java/nu/frigear/sysgear/   the Kotlin plugin, gateway service and receivers
ios/App/App/SysgearSmsPlugin.swift              the Swift plugin (assisted send, Shortcuts pairing in the Keychain)
ios/App/App/SysgearIntents.swift                the Shortcuts actions (Report Text, Get Waiting Texts, Mark Text Sent)
test/unit/                      vitest, no Nuxt
```

- The phone keeps one credential: the device token (`smd_…`), in secure storage (`@aparajita/capacitor-secure-storage`).
  The Android gateway service keeps a Keystore-encrypted copy so it runs after a reboot without the app. The server
  origin and device id are in Preferences.
- An admin's sign-in (`useAdminSignIn`) is used for one call and signed out right after; a stray one is signed out on
  start. Never keep or reuse it.
- Settings are locked. An unlock code is spent by the first `PATCH /api/sms/device/channels`, which also proves it;
  then the settings stay unlocked on the phone for 10 minutes (unpair).
- Android: `SmsGatewayService` (foreground service, type `remoteMessaging`) claims every 20 s (sooner after a push or
  a full claim), sends per subscription id with `SmsManager`, reports sent / delivered / failed, posts received texts
  (`SmsReceiver`, with the SIM's subscription id) and queues them while offline, heartbeats every minute, restarts on
  boot (`BootReceiver`). It is sideloaded or installed by MDM: Play only allows SMS permissions for default SMS apps.
- iOS: no API sends or reads texts. "Send waiting messages" opens the compose sheet per message. Two Shortcuts
  automations (`settings/ios-shortcut.vue`) send and receive with the app's App Intents (`SysgearIntents.swift`): they
  read the server, token and receive number from a Keychain item the app writes (`setShortcutAccess`, after first
  unlock, this device only), so the token never goes into a shortcut. An app cannot make the automations itself.
- Push wake-ups only with `NUXT_PUBLIC_SYSGEAR_PUSH=true` and Firebase / APNs set up; without it the gateway polls.
- `@byteowls/capacitor-sms` is not used: v7 has no Swift Package Manager support (Capacitor 8's iOS default), so the
  plugin's `compose` does the same in a few lines (`MFMessageComposeViewController`, Android `ACTION_SENDTO`).
- After changing `appId`, delete `ios/` and `android/`, run `pnpm sysgear:native`, then move the Kotlin and Swift files
  back (see `android/`'s `MainActivity`, `ios/App/App/SysgearViewController.swift`).

## Before finishing

From the repository root: `pnpm --filter ./apps/sysgear lint`, `pnpm --filter ./apps/sysgear test`,
`pnpm --filter ./apps/sysgear build`, and with a JDK 21 and the Android SDK `pnpm sysgear:apk` (Gradle assembleDebug).
Never commit `.nuxt/`, `.output/`, `.env` or `capacitor.config.json`.
