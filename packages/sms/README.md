# @frigear-nu/sms

SMS for Nuxt apps: send and receive text messages through Twilio, shared Android or iOS phones paired through a
the Sysgear phone app, or your own provider. It has numbers per provider, routing that picks a number and fails over to the
next, an outbox and inbound log, light group sends from the admin, and `sms:*` hooks. It is the SMS driver of
`@frigear-nu/notify` and, with `@frigear-nu/inbox`, its `sms` channel. Twilio is called with `fetch` and its webhooks
are checked with Web Crypto, so it runs on Cloudflare Workers.

## Quick Setup

Installs `@frigear-nu/auth`, `notify` and `ui` for you. `@nuxthub/core` with `hub.db` (message log, paired phones,
admin-managed providers), `@frigear-nu/push`, `@frigear-nu/inbox`, `@frigear-nu/admin` and `@frigear-nu/menu` are
optional.

```bash
pnpm add @frigear-nu/sms
```

```ts
export default defineNuxtConfig({
  modules: ['@nuxthub/core', '@frigear-nu/sms'],
  sms: {
    database: 'auto', // on when the app has hub.db
    providers: {
      // Filled in by NUXT_SMS_PROVIDERS_TWILIO_ACCOUNT_SID, _AUTH_TOKEN and _NUMBERS.
      twilio: { type: 'twilio', accountSid: '', authToken: '', numbers: '' },
    },
  },
})
```

With the database, generate and commit a migration for its tables. Point the Twilio number's incoming message webhook
at `https://<host>/api/sms/webhooks/<providerId>/inbound`. Providers added in the admin have their secrets sealed with
`NUXT_SMS_SECRET_KEY` (32+ characters), or a key derived from `NUXT_APP_SECRET`.

Other options: `extraProviders`, `claimTimeoutSeconds` (60), `iosClaimTimeoutSeconds` (600), `offlineAfterMinutes`
(5), `retentionDays` (90, `false` keeps messages), `batchSize` (100), `cron` (`'* * * * *'` for the `sms:sweep` and
`sms:deliver` tasks) and `pages.admin` (`/admin/sms`).

## Sending

```ts
// Server (auto-imported)
await sendSms({ to: '+4512345678', body: 'Your shift starts at 18:00.', source: 'shifts', event })
// { id: 'smo_…', status: 'sent', numberId: 'twilio:+4520000001', providerId: 'twilio', externalId: 'SM…', error: null }
```

Routing tries `from` first if given, then the operation's numbers, by default number and priority, and fails over on a
provider error. Feature code usually sends through Notify (`dispatchSMSNotification`, `notifyUser`) instead.

## Your own provider

```ts
import { defineSmsProvider, extendSms } from '@frigear-nu/sms/utils'

// In a module's setup():
extendSms(nuxt, {
  providers: [{ type: 'acme', label: 'Acme SMS', adapter: resolver.resolve('./runtime/acme'), configSchema: [{ key: 'apiKey', label: 'API key', secret: true, required: true }] }],
})

// runtime/acme.ts
export default defineSmsProvider({
  async send({ provider, number, message }) {
    const sent = await $fetch<{ id: string }>('https://sms.acme.test/send', { method: 'POST', headers: { authorization: `Bearer ${provider.secrets.apiKey}` }, body: { from: number.number, to: message.to, text: message.body } })
    return { externalId: sent.id }
  },
})
```

## Hooks

`sms:received`, `sms:sent`, `sms:delivered`, `sms:failed` and `sms:device:status` are Nitro hooks. Admin access uses
`system-admin:*`, group sends `sms:broadcast`, and paired phones a token that only holds `sms:device`.

Full documentation: <https://docs.frigear.dev/modules/communication/sms>.
