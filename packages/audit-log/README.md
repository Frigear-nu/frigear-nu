# @frigear-nu/audit-log

An append-only audit log. Modules record who downloaded, changed or reached what with one server call, and staff
review the log at `/admin/audit-log` and download it as CSV.

- **Recording** (server, auto-imported): `recordAudit(event, { action, kind, module, target?, data? })` reads the actor
  and how they called (session, API token, OAuth) from the request; `recordSystemAudit({...})` is for tasks and
  webhooks; `recordDownload(event, { action, module, format, rowCount, filters })` is what every download calls. A
  failed write is logged and never fails the request. Each entry fires the `audit:recorded` Nitro hook.
- **Viewer** (`/admin/audit-log`, with `@frigear-nu/admin`, in the Settings group): filter by kind (Downloads first),
  module, period and search, open an entry in a slideover. `audit:pii`, granted to `admin`.
- **Export**: the entries the filters match as CSV (formula-safe cells), itself recorded as `audit.exported`.
  `audit-export:pii`, granted to `admin`.
- **Retention**: unset keeps every entry; `retentionDays` adds the nightly `audit:prune` task.

Both permissions are sensitive: `*` never covers them, so a host that gives its admins `*` grants them by name.

## Quick Setup

```ts
export default defineNuxtConfig({
  modules: ['@nuxthub/core', '@frigear-nu/admin', '@frigear-nu/audit-log'],
  auditLog: { retentionDays: 730 },
})
```

Generate and commit a migration for the `audit_log` table in your app (see the repository `AGENTS.md`).

Docs: [docs.frigear.dev/modules/platform/audit-log](https://docs.frigear.dev/modules/platform/audit-log).
