# @frigear-nu/push

Mobile push notifications for Nuxt apps. A Capacitor app registers its device, and the server delivers pushes to
Android through Firebase Cloud Messaging (FCM) and to iOS through FCM or straight to Apple Push Notification service
(APNs), with signed tokens and no provider SDK. It is the push driver of `@frigear-nu/notify`, so feature code sends
with `dispatchPushNotification` or `notifyUser` and never imports this package. It does not send web push to browsers.

The module follows the app's `authentication.mode`: in **server mode** (the default) it adds the `push_devices` table,
device routes, an `/account/devices` page, a Devices tab on the admin user page (with `@frigear-nu/admin` and
`@frigear-nu/widget`) and `sendPush`; in **client mode** (a Capacitor app with `@frigear-nu/mobile`) it adds
`usePushDevice()` and a plugin that registers the device when someone signs in.

## Quick Setup

Server mode requires `@nuxthub/core`; it installs `@frigear-nu/auth`, `users` and `notify` for you.

```ts
export default defineNuxtConfig({
  modules: ['@nuxthub/core', '@frigear-nu/push'],
  push: {
    settings: { delivery: 'providers', autoRegister: true }, // delivery: 'log' | 'providers'
    pages: { devices: '/account/devices' }, // or false
  },
})
```

Generate and commit a migration for the `push_devices` table. Then send through Notify:

```ts
await dispatchPushNotification({ userIds: [42], title: 'Your shift tomorrow', body: 'You work 18:00 to 23:00.', url: '/shifts/42' })
// { sent: 1, failed: 0, revoked: 0 }
```

`title` and `body` can be one text per locale (`{ da: '…', en: '…' }`); each device gets its own language.

## Credentials

Without credentials pushes are only written to the server log, so development needs no setup. Set them as environment
variables:

```bash
NUXT_PUSH_DELIVERY=providers             # log | providers (default: providers once credentials are set)
NUXT_PUSH_FCM_SERVICE_ACCOUNT='{...}'    # Firebase service account JSON
NUXT_PUSH_IOS=apns                       # apns (default) | fcm, for iOS devices registered without a provider
NUXT_PUSH_APNS_KEY_ID=...                # only for sending to APNs directly
NUXT_PUSH_APNS_TEAM_ID=...
NUXT_PUSH_APNS_TOPIC=com.example.app
NUXT_PUSH_APNS_PRIVATE_KEY=...           # the .p8 key, \n for line breaks
NUXT_PUSH_APNS_SANDBOX=true              # development builds
NUXT_PUSH_TIMEOUT_MS=10000
```

APNs needs `node:http2`, which Cloudflare Workers lack: there, have iOS register its FCM token (with
`@capacitor-firebase/messaging`) or relay through `setPushHttp2Transport(transport)`. Dead tokens and three refused
pushes in a row revoke a device; one failing device never fails the call.

## The mobile app

Install `@capacitor-firebase/messaging` (FCM token on iOS and Android) or `@capacitor/push-notifications` (APNs token
on iOS), and ask for the `push:devices` scope:

```ts
export default defineNuxtConfig({
  modules: ['@frigear-nu/mobile', '@frigear-nu/push'],
  authentication: { mode: 'client', client: { scopes: ['openid', 'push:devices'] } },
})
```

With `push.settings.autoRegister: false`, call `usePushDevice().register()` yourself, and `unregister()` before
signing out.

## Server helpers and routes

Auto-imported: `sendPush`, and for devices that belong to something other than a user (a shared phone another module
pairs) `registerPushDeviceForOwner`, `sendPushToOwners`, `listPushDevicesOfOwner` and `removePushDevicesOfOwner`.
Routes live under `/api/push/me/devices` (`push:devices`) plus `GET /api/admin/users/:id/push-devices` (`push:manage`)
and `POST /api/admin/push/test` (`push:send`); typed paths are in `pushApi` from `@frigear-nu/push/api`. The hook
`push:device:registered` fires after a device is stored.

Full documentation: <https://docs.frigear.dev/modules/communication/push>.
