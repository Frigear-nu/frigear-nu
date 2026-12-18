# @frigear-nu/root
> NOTE: In the future this code will be replacing [frigear-nu/nuxt-frigear-nu](https://github.com/Frigear-nu/nuxt-frigear-nu) as the main frigear nuxt application.


[Deployed Main Website](https://)
A Rewrite of the previous nuxt [simple content site](https://github.com/hareland/simple-content-site) based website of [frigear.nu](https://github.com/Frigear-nu/nuxt-frigear-nu) to a more modular and composable format.

The purpose of this repo is to provide a base for building a modular nuxt application with shared modules and components that can be used across multiple applications within the frigear ecosystem.

## Quick start: a new app on the modules

The modules are **Nuxt 4** modules (Nuxt `^4.6`, `app/` directory structure); Nuxt 3 is not supported.
[`.starters/workspace`](./.starters/workspace) is a ready pnpm workspace with one Nuxt 4 app (`apps/web`) that has
register/login, `/account` pages and an `/admin` user admin. Create a project from it with the CLI
(`pnpm create frigear-app my-app --platform web`), or copy it with [giget](https://github.com/unjs/giget):

```bash
pnpx giget@latest gh:Frigear-nu/frigear-nu/.starters/workspace my-app
cd my-app
git init
corepack enable
pnpm install
pnpm prepare:env   # creates apps/web/.env with a session password; set NUXT_ACL_ADMINS (your email) there
pnpm dev
```

Open http://localhost:3000, create an account with the email in `NUXT_ACL_ADMINS`, open the verification link printed
in the terminal, then visit `/account` and `/admin`.
The full walkthrough, including how to add more modules, is the
[Workspace starter guide](./apps/docs/content/4.examples/1.starters/1.workspace.md) in the docs. For an iOS and Android app,
use one of the mobile starters below, and for macOS, Windows and Linux the desktop starter. Not sure which? The [Quick start](./apps/docs/content/1.get-started/2.installation.md) compares them.

To work on this repository itself, see [Local development](./apps/docs/content/6.contribute/2.local-development.md).

## Starters

Templates for new projects, copied with `pnpx giget@latest gh:Frigear-nu/frigear-nu/.starters/<starter> <dir>`. They
are not part of this workspace: they use the published versions.

- [.starters/workspace](./.starters/workspace) - pnpm monorepo + Nuxt 4 app wired to users, auth, authorization, account and admin ([guide](./apps/docs/content/4.examples/1.starters/1.workspace.md))
- [.starters/mobile](./.starters/mobile) - pnpm monorepo + Capacitor app on `@frigear-nu/mobile` that signs in at frigear.nu or any OpenID Connect issuer ([guide](./apps/docs/content/4.examples/1.starters/2.mobile.md))
- [.starters/mobile-standalone](./.starters/mobile-standalone) - the workspace starter plus the mobile app, with `apps/web` as its OAuth server and API ([guide](./apps/docs/content/4.examples/1.starters/3.mobile-standalone.md))
- [.starters/desktop](./.starters/desktop) - pnpm monorepo + Tauri desktop app on `@frigear-nu/desktop` that signs in at any OpenID Connect issuer, or runs offline with its own server ([guide](./apps/docs/content/4.examples/1.starters/4.desktop.md))
- [.starters/multi-platform](./.starters/multi-platform) - the standalone mobile starter plus the desktop app, all three signing in at `apps/web` ([guide](./apps/docs/content/4.examples/1.starters/5.multi-platform.md))


## Apps

- [@frigear-nu/website](./apps/website) - the main website application
- [@frigear-nu/docs](./apps/docs) - the documentation application
- [@frigear-nu/mobile-app](./apps/mobile) - the Frigear app for iOS and Android (Capacitor): the website's dashboard, crew, shifts, help center and account, plus a Wallet (Frigear ID, tickets, and a QR scanner for crew and staff), signed in at the website; everything else opens there. Release builds use the production app's client id from the release environment
- [@frigear-nu/sysgear](./apps/sysgear) - Frigear Sysgear, the app of the shared "BA phone" passed between crew. Its first feature is SMS for `@frigear-nu/sms` (Android sends and receives through its SIM cards; iPhones through Shortcuts automations); MDM guided access and an unlock sign-in are planned. Paired by QR code or an admin's sign-in, with status, a compose screen and admin-locked settings. Sideloaded or installed by MDM
- [@frigear-nu/showoff](./apps/showoff) - The showoff video of the website: seeds a fresh local instance with invented demo data, records each screen with Playwright and composes the teaser in Remotion (`pnpm showoff:seed`, `showoff:record`, `showoff:render`). Private, never deployed


## Packages

- [@frigear-nu/ui](./packages/ui) - Shared UI components
- [@frigear-nu/base](./packages/base-layer) - Nuxt layer with the shared config, UI defaults and content-driven pages that websites extend
- [@frigear-nu/cli](./packages/cli) - CLI for new projects, apps and modules (`pnpx @frigear-nu/cli init`, `platform add`, `module list`, `module add`, `module create`, `upgrade`)
- [create-frigear-app](./packages/create-frigear-app) - `pnpm create frigear-app`: runs the latest CLI's `init`
- [@frigear-nu/eslint-config](./packages/eslint-config)
- [@frigear-nu/module-kit](./packages/module-kit) - Shared module kit for building nuxt modules within frigear
- [@frigear-nu/oauth-server](./packages/oauth-server) - OAuth 2.0 / OpenID Connect server: role-restricted applications, PKCE, host-enriched tokens, a scope registry for every service
- [@frigear-nu/oauth-resource](./packages/oauth-resource) - OAuth resource server (defaults to frigear.nu): accepts the issuer's `at+jwt` access tokens (JWKS, audience, scopes), provisions users and allows the mobile app's bearer CORS
- [@frigear-nu/mobile](./packages/mobile) - Capacitor app shell for Nuxt: one tab registry for native and web tab bars, page titles, safe areas, haptics, deep links, the Android back button and the `frigear-mobile` CLI
- [@frigear-nu/desktop](./packages/desktop) - Tauri v2 desktop shell for Nuxt (macOS, Windows, Linux): a static SPA that signs in with `@frigear-nu/auth` in client mode, generated `tauri.conf.json` and capabilities, deep links, window controls and the `frigear-desktop` CLI
- [@frigear-nu/auth](./packages/auth) - Authentication: sign-in flows (password, magic link, OAuth, passkeys), user API tokens and one `requireAuth` for cookie sessions, tokens and OAuth access tokens, plus the permission engine (permissions, policies, `authorize`); or, in client mode, a public PKCE client for SPAs and Capacitor apps
- [@frigear-nu/mcp](./packages/mcp) - Scoped, PII-safe MCP tools contributed by modules on top of `@nuxtjs/mcp-toolkit`
- [@frigear-nu/users](./packages/users) - The user entity: users table, staff administration and self-service profile, email and password changes
- [@frigear-nu/notify](./packages/notify) - Email notification driver/dispatch Nuxt module (app chooses the driver), shared across modules
- [@frigear-nu/email-templates](./packages/email-templates) - Vue email templates for notify (nuxt-email-renderer): typed `sendEmailTemplate`, and module emails rendered from templates the host can override
- [@frigear-nu/menu](./packages/menu) - Named, shareable navigation menus (`extendMenu`, Nuxt Content, `useMenu`) contributed to by other frigear modules
- [@frigear-nu/widget](./packages/widget) - Named widget areas that modules contribute components to and hosts render (`extendWidgets`, `<WidgetArea>`, `widgets:filter`)
- [@frigear-nu/admin](./packages/admin) - Generic admin area: guarded shell, dashboard and navigation that other modules register into
- [@frigear-nu/authorization](./packages/authorization) - Roles, role assignment and the roles admin, plus the client side of access control (`useAuthorization`, `<Can>`, route rules) on the permission engine of `@frigear-nu/auth`
- [@frigear-nu/account](./packages/account) - Account area pages (profile, security, documents, API tokens) over the users and auth modules
- [@frigear-nu/preferences](./packages/preferences) - Typed per-user preferences that modules and the host register (`definePreferences`), stored in one JSON column on `users` and optionally forwarded to OAuth apps as claims
- [@frigear-nu/stripe](./packages/stripe) - Core Stripe plumbing: SDK access, customer linking and a verified, idempotent webhook other modules subscribe to
- [@frigear-nu/subscriptions](./packages/subscriptions) - Recurring Stripe subscriptions: host-defined plans, checkout, entitlements
- [@frigear-nu/payments](./packages/payments) - One-time Stripe payments (Checkout, refunds) with lifecycle hooks driven by verified Stripe events
- [@frigear-nu/events](./packages/events) - Events with ticket types, addons, capacity, membership requirements, payments and QR check-in
- [@frigear-nu/forms](./packages/forms) - Dynamic, database-stored forms (single page or stepped) with conditional fields, file uploads, submissions and email delivery
- [@frigear-nu/cookie-consent](./packages/cookie-consent) - GDPR cookie consent banner with categories other modules contribute to, `onCookieConsent` gating and consent stored as proof on the user
- [@frigear-nu/operations](./packages/operations) - The occasions Frigear works at (a festival bar, a venue season) with a period, place, status and public page; the anchor crew, shifts and maps attach to
- [@frigear-nu/dashboard](./packages/dashboard) - Customisable dashboards that modules add items to (`extendDashboard`), rendered with `<Dashboard>` or a page's own layout (`useDashboard`), with a per-user layout (order, hidden, collapsed) and a mobile Home tab
- [@frigear-nu/teams](./packages/teams) - Teams owned by an operation or the platform, members with roles from a ladder per team kind, and mapping rules that give global roles and plans a team role at read time; answers the audience hooks and adds a `teams` OAuth claim
- [@frigear-nu/crew](./packages/crew) - An operation's crew: applications through a forms form, approvals, waiting list, invite links and status emails, built on teams; answers the audience viewer hook with the operations a person works at
- [@frigear-nu/help-center](./packages/help-center) - Bilingual help articles in categories, public or visible per role, categories shown as FAQ accordions with global `Faq`, `FaqGrid`, `FaqSectionList` and `FaqCard` components, onboarding checklists that track what each volunteer has read, article links by email and SMS, a public area (`/help`) and a signed-in area (`/account/help`), and articles from the database or Nuxt Content
- [@frigear-nu/push](./packages/push) - Push notifications: device registration, FCM and APNs delivery (`sendPush`), per-user email, SMS and push choices with a topic registry (`extendNotificationTopics`) and `notifyUser`; runs in server and client mode
- [@frigear-nu/shifts](./packages/shifts) - An operation's shifts: schedules (draft, published), shift roles, bulk creation in a time zone, assignment with guard warnings, swaps between volunteers or with a lead's approval, check-in by a lead's scan, a station's rotating QR code or location, shift-end automation (no-shows, the leads' digest), who is on shift now with the lead on duty, reminders, a calendar feed, broadcasts and earned perks, built on crew and teams
- [@frigear-nu/maps](./packages/maps) - A building block for modules that store a place or a layout: a location picker on OpenStreetMap, a plane layout editor with underlay and snapping, web and mobile viewers with live layers, feature kinds (`extendMaps`), zod schemas and geometry helpers
- [@frigear-nu/inbox](./packages/inbox) - Shared support inboxes: the contact form, email, WhatsApp, Messenger and Instagram in one staff inbox, with assignment, internal notes, threads hidden from lower roles, an audit log, retention and GDPR export and erase; channels other modules add with `extendInbox`
- [@frigear-nu/short-links](./packages/short-links) - App-global link shortener any module can use: random or vanity codes, a public redirect (`/l/:code/:subject`), click counts without IP addresses, a `short-links:clicked` hook for attribution, retention and an admin page
- [@frigear-nu/documents](./packages/documents) - Files in nested folders in NuxtHub Blob, where who may see each one is a grant list that follows its folder unless it has its own; browsed at `/dashboard/documents`, managed at `/admin/documents`, downloads typed by their bytes
- [@frigear-nu/campaigns](./packages/campaigns) - Lists people sign up to, also without an account, with double opt-in by email or SMS, stored consent proof, signed one-click unsubscribe links, the global `ListSignup` component (and a plain HTML form for other sites), lists offered or added at account sign-up, signups from a Forms form, the account page and the staff pages for lists and subscribers
- [@frigear-nu/sms](./packages/sms) - SMS through Twilio, shared phones paired with the Sysgear app and providers other modules add (`extendSms`): numbers, routing with failover (`sendSms`), an outbox and inbound log, light sends to groups, `sms:*` hooks, the SMS driver of notify and the `sms` channel of inbox; works without a database on config providers
- [@frigear-nu/slack](./packages/slack) - A Slack bot from handler files in `server/slack/**`: slash commands with subcommands and help, events, buttons, modals, shortcuts and messages on one signed URL, a generated app manifest, a built-in App Home, account linking to app users, one workspace by bot token or many by OAuth, and `slack:*` hooks
- [@frigear-nu/audit-log](./packages/audit-log) - An append-only audit log: `recordAudit` / `recordDownload` / `recordSystemAudit` read the actor and credential from the request and never fail it, an `audit:recorded` hook, the staff viewer at `/admin/audit-log` with filters and a formula-safe CSV export (both sensitive `:pii` permissions), and optional retention (`audit:prune`)
