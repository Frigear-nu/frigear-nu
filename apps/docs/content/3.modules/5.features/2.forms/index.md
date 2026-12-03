---
title: Forms
description: Publish forms your staff edit without a deploy, and store, email or forward every submission.
navigation:
  title: Overview
---

Forms lets you publish contact forms, sign-ups and applications without building a page for each one.
[Staff](/guide/concepts/glossary) build a form in the admin area, or you define it in code. Every submission is stored,
emailed or passed to your own code. Use it when visitors or users should send you structured answers. For settings a
user keeps on their own account, use [Preferences](/modules/identity/preferences) instead.

The package is `@frigear-nu/forms`. Each form is a definition stored in the database.

## What you get

- **Pages** (opt-in): a public page per form at `/forms/:slug`. `<FormRenderer>` and a Markdown embed place a form on
  any other page.
- **Admin area** (opt-in, with [Admin](/modules/interface/admin)): the form list at `/admin/forms`, a visual builder for
  each form, and its submissions.
- **Server routes** (on by default): read and submit a published form, and a staff API for forms, submissions and
  access. The staff API is guarded by the `forms:manage` and `forms:credentials`
  [permissions](#permissions), which the `admin` role holds.
- **Composables and helpers** (on by default): `defineForm()` to write a form in code, and a hook that receives every
  submission.
- **MCP tools** (opt-in): list and submit forms, and manage them as staff, through [MCP](/modules/features/mcp).
- **Emails** (opt-in per form): each submission is emailed through [Notify](/modules/communication/notify) to the recipients
  the form names. Your app picks the Notify driver; until it does, emails are not sent.

:module-runtime{server client}

::note
**Installed for you:** [Notify](/modules/communication/notify), [Auth](/modules/identity/auth),
[Users](/modules/identity/users), [MCP](/modules/features/mcp), [UI](/modules/interface/ui) and Module Kit.
**You add:** `@nuxthub/core` (Forms turns on its key-value storage for rate limiting and blob storage for uploads), and
`@nuxt/ui` for the pages.
**Optional:** [Admin](/modules/interface/admin) for the admin pages, and [Menu](/modules/interface/menu) for the admin
sidebar item.
::

## Quick setup

::steps

### Install Forms

```bash
pnpm add @frigear-nu/forms @nuxthub/core
```

### Add it to nuxt.config.ts

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  modules: ['@nuxthub/core', '@frigear-nu/forms'],
  forms: {
    settings: {
      pages: { form: true, admin: true, adminForm: true, adminSubmissions: true, adminSubmission: true },
    },
  },
})
```

### Generate the migration

:::warning
Without a [migration](/guide/concepts/glossary) the form tables do not exist, and creating or submitting a form fails.
:::

Forms adds six tables. Generate the migration and commit it:

```bash
pnpm db:generate
```

### Decide who manages forms

:::warning
Staff routes check permissions through [Authorization](/modules/identity/authorization). Without a role that holds
`forms:manage`, nobody can manage forms. The `admin` role holds it by default.
:::

To let another role manage forms, grant the permissions in your config. `forms:*` covers `forms:manage`,
`forms:credentials` and `forms:submit`, but not `forms:pii`, which you grant by name:

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  authorization: {
    roles: {
      manager: { label: 'Coordinator', grant: ['forms:*', 'users:read', 'users:list'], inherit: ['user'] },
    },
  },
})
```

::

::callout{color="success" icon="i-lucide-check"}
**What you should see:** signed in as staff, `/admin/forms` lists your forms. A published form answers at
`/forms/<slug>`.
::

## Options

Options go under the `forms` key.

| Option | Type | Default | Purpose |
| --- | --- | --- | --- |
| `settings.pages.form` | `string \| boolean` | off | The public form page. `true` is `/forms/:slug`. |
| `settings.pages.admin` | `string \| boolean` | off | The admin form list. `true` is `/admin/forms`. |
| `settings.pages.adminForm` | `string \| boolean` | off | The builder. `true` is `/admin/forms/:id`. |
| `settings.pages.adminSubmissions` | `string \| boolean` | off | A form's submissions. `true` is `/admin/forms/:id/submissions`. |
| `settings.pages.adminSubmission` | `string \| boolean` | off | One submission. `true` is `/admin/forms/:id/submissions/:submissionId`. |
| `settings.rateLimit` | `number` | `10` | Submissions per client and form in one window. `0` turns rate limiting off. |
| `settings.rateLimitWindowSeconds` | `number` | `600` | The length of the window. |
| `settings.mcp` | `boolean` | `false` | Adds the module's [MCP tools](/modules/features/forms/server#mcp-tools). |
| `seed.enabled` | `boolean` | `false` | Inserts `seed.forms` at startup. |
| `seed.forms` | `SeedForm[]` | `[]` | `{ slug, name, type?, status?, definition }`. `type` is `form` (default) or [`template`](/modules/features/forms/server#templates); `status` defaults to `draft`. |
| `managed` | `SeedForm[]` | `[]` | Forms managed in nuxt.config: read-only in the admin, kept in line with this list. `status` defaults to `published` (`draft` for a template). See [Managed forms](/modules/features/forms/server#managed-forms). |
| `captcha.<provider>.siteKey` | `string` | `''` | The public site key. |
| `captcha.<provider>.secretKey` | `string` | `''` | The secret key, used only on the server. |
| `captcha.defaultProvider` | `CaptchaProvider` | `'turnstile'` | The provider of a captcha field that names none. |
| `encryptionKey` | `string` | `''` | The key that encrypts [per-form secrets](/modules/features/forms/server#per-form-secrets). |
| `companyLookup.drivers.<country>` | `string \| false` | none | A built-in driver, `custom` or a path to your own driver. Turns on [company lookups](/modules/features/forms/definition#company-lookup) for a country. |
| `companyLookup.rateLimit` | `number` | `30` | Company lookups per client in one `settings.rateLimitWindowSeconds` window. `0` turns the limit off. |

**`settings.pages.*`** paths keep the parameters of the default, such as `:slug`. Admin pages need Admin.

**`settings.rateLimit`** also caps wrong password attempts, on a separate counter with the same window. `0` turns both
off.

**`captcha.<provider>`** is `turnstile`, `recaptcha` or `hcaptcha`.

**`companyLookup.drivers`** names a driver per country (ISO code): a built-in driver, a path to your own driver, or
`custom`. The drivers are set at build time, because the browser needs to know which countries have lookups and only the
drivers you name are bundled.

| Country | Register | Built-in drivers |
| --- | --- | --- |
| `DK` | CVR | `apicvr`: [apicvr.dk](https://apicvr.dk), a free register API that needs no key. |
| `NO` | Enhetsregisteret | `brreg`: [Brønnøysundregistrene's open API](https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/index.html), free and keyless. |

```ts
forms: { companyLookup: { drivers: { DK: 'apicvr', NO: 'brreg' } } }
```

**Your own driver.** To use another register (a paid one, one that needs a key, your own records), set the country to a
path from your app's root. The file's default export is a driver made with `defineCompanyLookupDriver`, which the server
auto-imports. The driver only maps the register's answer, because the module does the rest:

- It passes `lookup` a number that is normalized and checked, so `DK 12 34 56 74` arrives as `12345674`.
- It caches answers for 24 hours. Empty answers are not cached.
- It turns a thrown error into a `502` "register unavailable" warning in the form.

```ts [nuxt.config.ts]
forms: { companyLookup: { drivers: { DK: './server/company-lookup/my-register' } } }
```

```ts [server/company-lookup/my-register.ts]
type RegisterCompany = { id: string, name: string, street: string, zip: string, town: string, closed: boolean }

const toCompany = (company: RegisterCompany) => ({
  country: 'DK' as const,
  number: company.id,
  name: company.name,
  address: company.street,
  postalCode: company.zip,
  city: company.town,
  active: !company.closed,
})

const register = $fetch.create({
  baseURL: 'https://register.example/v1',
  headers: { authorization: `Bearer ${process.env.MY_REGISTER_KEY}` },
})

export default defineCompanyLookupDriver({
  // One company by number; null when the register has none.
  async lookup(number) {
    const company = await register<RegisterCompany | null>(`/companies/${number}`).catch((error) => {
      if (error.statusCode === 404) return null
      throw error
    })
    return company ? toCompany(company) : null
  },
  // Up to ten companies by the start of a name, for the search button; return [] if the register cannot search.
  async search(name) {
    return (await register<RegisterCompany[]>('/companies', { query: { name } })).map(toCompany)
  },
})
```

Keep the file out of `server/api`, `server/routes`, `server/middleware` and `server/plugins`: Nitro registers every file
in those folders as a handler, middleware or plugin. A country can only use a driver once the package can check its
numbers (see [More countries](/modules/features/forms/definition#company-lookup)).

To change or add to an answer instead of replacing the register, for example to flag companies on a block list, listen
to the [`forms:company:lookup`](/modules/features/forms/reference#hooks) hook. With `custom`, the country has no driver
and only that hook answers. The module's tests use `custom` to answer without a network.

**`encryptionKey`** falls back to a key derived from `NUXT_APP_SECRET` (see [Secrets](/get-started/configuration#secrets)).
`NUXT_ENCRYPTION_KEY` and `NUXT_SESSION_PASSWORD` come before it, in that order, but are deprecated: they only keep
secrets encrypted with them readable.

### Runtime config

| Env var | Option |
| --- | --- |
| `NUXT_FORMS_SEED_ENABLED` | `seed.enabled` |
| `NUXT_PUBLIC_FORMS_CAPTCHA_TURNSTILE_SITE_KEY`, `…_RECAPTCHA_SITE_KEY`, `…_HCAPTCHA_SITE_KEY` | `captcha.<provider>.siteKey` |
| `NUXT_FORMS_CAPTCHA_TURNSTILE_SECRET_KEY`, `…_RECAPTCHA_SECRET_KEY`, `…_HCAPTCHA_SECRET_KEY` | `captcha.<provider>.secretKey` |
| `NUXT_PUBLIC_FORMS_CAPTCHA_DEFAULT_PROVIDER` | `captcha.defaultProvider` |
| `NUXT_FORMS_ENCRYPTION_KEY` | `encryptionKey` |

## Permissions

Forms registers these permissions with [Authorization](/modules/identity/authorization). A staff route calls
`authorize(event, 'forms:manage')`.

| Permission | Flags | Held by default | What it allows |
| --- | --- | --- | --- |
| `forms:manage` | | `admin` | Create and edit forms, read their submissions and files, and deliver them again. |
| `forms:credentials` | sessionOnly | `admin` | Create and remove form access tokens, passwords and secrets. Cookie sessions only. |
| `forms:pii` | sensitive | `admin` | Sensitive (MCP only): gates submission answers and file names in MCP tool output. The admin HTTP API, submissions included, is gated by `forms:manage`. A `*` or `forms:*` grant never covers it. |
| `forms:submit` | implicit | every signed-in user | Submit forms as you, and read forms that need a signed-in user. |

- **Scope:** `forms` (label "Submit forms") expands to `forms:submit`. A token or OAuth client with it can submit as the
  user, and nothing else.
- **Roles, requirements and policies:** the module ships none. The `admin` role receives the staff permissions through
  the module's default grants. If you replace the `admin` role with `replace: true`, grant them again yourself. A
  [`definePolicy`](/modules/identity/authorization/policies) you add runs on the routes that act on one form; give the
  staff lists the same rule in the [`forms:list:filter`](/modules/features/forms/server#let-staff-manage-forms) hook.
- **Why `forms:credentials` is separate:** minting or removing a way into a form is a credential change, so it is session
  only. A role that grants `forms:manage` by name must grant `forms:credentials` too.

See [roles and requirements](/modules/identity/authorization/roles-and-requirements) for how roles are built and merged.

## Recorded actions

Recorded with `recordAction` ([Recorded actions](/modules/platform/module-kit/registries-and-menus#recorded-actions)): the [Audit log](/modules/platform/audit-log) keeps each, and the [Activity](/modules/platform/activity) feed shows those marked feed to the people they were about (their `user` scope) and to staff. None is shared with a team or an operation (`share: 'group'`).

| Action | Kind | Feed | Scopes |
| --- | --- | :---: | --- |
| `forms.form.published` | change | ✓ | none (staff feed) |
| `forms.form.unpublished` | change | ✓ | none (staff feed) |
| `forms.submissionFile.downloaded` | download |  | none |

## Module pages

| Page | What it covers | For |
| --- | --- | --- |
| [Definition](/modules/features/forms/definition) | What a form is made of: fields, conditions, phone fields, open periods, the email, captcha and the builder. | App developers |
| [Server API](/modules/features/forms/server) | Submitting, who may submit, rate limits, secrets, seeding, staff access and MCP tools. | App developers and module authors |
| [App](/modules/features/forms/app) | Pages, components, the Markdown embed, composables and utils. | App developers |
| [Reference](/modules/features/forms/reference) | Hooks, routes, tables and translations. | App developers |

## Next steps

- [Build a form](/examples/tasks/build-a-form) – define a contact form in code, seed it and receive it by email.
- [Definition](/modules/features/forms/definition) – add steps, conditional fields, uploads and an open period.
- [Send an email](/examples/tasks/send-an-email) – pick the Notify driver that delivers form emails.
