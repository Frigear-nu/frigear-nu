# @frigear-nu/campaigns

Lists people sign up to, also without an account (the readers of your news, the volunteers of an event, the members
of a club), with double opt-in by email or SMS, a stored consent proof per subscription, one-click unsubscribe links,
the `<ListSignup>` component and the staff pages for the lists. Every message goes through [notify](../notify), on the drivers the app sets.

- Tables `campaign_lists`, `campaign_contacts`, `campaign_subscriptions`, `campaigns`, `campaign_links`,
  `campaign_deliveries` and `campaign_clicks` (sqlite and postgresql).
- Public routes: `GET /api/campaigns/lists/:slug`, `POST /api/campaigns/lists/:slug/subscribe` (rate limited, optional
  captcha through forms, CORS for `corsOrigins`, the same answer for every address), `POST /api/campaigns/confirm/:token`
  and `POST /api/campaigns/unsubscribe/:token` (RFC 8058 one-click).
- `GET`/`PATCH /api/campaigns/me/subscriptions` for the signed-in user (`campaigns:subscriptions`).
- Staff routes under `/api/admin/campaigns/lists` (`campaigns:manage`; addresses need `campaigns:pii`).
- Pages `/subscriptions/confirm`, `/subscriptions/unsubscribe` (both act on a button, never on opening the link),
  `/account/subscriptions`, and with `@frigear-nu/admin` `/admin/campaigns`, `/admin/campaigns/:id`,
  `/admin/campaigns/lists` and `/admin/campaigns/lists/:id` (one "Campaigns" item in the admin sidebar).
- The `campaigns-confirm` and `campaigns-message` email templates (with `@frigear-nu/email-templates`).
- Campaigns to lists (their subscribers, by email or SMS) and to people (users, by email, SMS or push; the
  `campaigns.message` notify topic, or `important` past the user's choices). Staff routes under `/api/admin/campaigns`
  (drafts, preview, send, schedule, cancel, stats, deliveries with `campaigns:pii`, a people lookup for the form); the `campaigns:deliver` task sends
  them in batches every minute, with tracked short links (`@frigear-nu/short-links`), an optional open pixel
  (`GET /api/campaigns/o/:token`) and `List-Unsubscribe` one-click headers.
- Managed campaigns: another module owns messages to its people (the `campaigns:owners` Nuxt hook and the
  `campaigns:owner:resolve` Nitro hook), timed from its dates, sent when something happens to it
  (`campaignsOwnerChanged`, `campaignsOwnerRemoved`, `campaignsTrigger`) or by hand, with its own notify topic,
  `{{variables}}`, its permission and a Messages tab on its page.

## Quick Setup

Requires `@nuxthub/core` with a database and KV (the rate limit). Auth, Users, Notify, Short Links and UI are installed for you;
Admin, Menu and Email Templates are optional, and Forms is needed for a captcha.

```ts
export default defineNuxtConfig({
  modules: ['@nuxthub/core', '@frigear-nu/users', '@frigear-nu/admin', '@frigear-nu/campaigns'],
  hub: { db: 'sqlite', kv: true },
  campaigns: {
    // Other sites allowed to post to the subscribe route from the browser.
    corsOrigins: ['https://example.org'],
  },
})
```

Generate and commit a migration for the new tables. Unsubscribe links are signed with a key derived from
`NUXT_APP_SECRET` (or `NUXT_CAMPAIGNS_SIGNING_KEY`).

Full documentation: `apps/docs/content/3.modules/6.communication/6.campaigns`.
