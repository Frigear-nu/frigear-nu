# @frigear-nu/activity

A curated activity feed. Modules record what happened once, with `recordAction` of `@frigear-nu/module-kit`; this
module keeps the actions their catalogue marks `feed: true` and shows each to the people it concerns.

- **Who sees what**: an action carries scopes (`operation`, `team`, `user`). A user sees the entries in their own scopes,
  which the `activity:scopes:resolve` Nitro hook collects (teams adds their teams, operations the operations they take
  part in). A provider that fails adds nothing: the feed fails closed.
- **Routes**: `GET /api/activity/me` (the caller's feed) and `GET /api/admin/activity` (everything, `activity:read`,
  granted to `admin`). Repeats of one action by one person within an hour read as one line.
- **Widgets**: "Recent activity" on the admin dashboard and "What's happening" on the signed-in hub, which stays hidden
  while it is empty.
- **Retention**: entries are kept 90 days (`retentionDays`), pruned nightly by the `activity:prune` task.

## Quick Setup

```ts
export default defineNuxtConfig({
  modules: ['@nuxthub/core', '@frigear-nu/admin', '@frigear-nu/dashboard', '@frigear-nu/activity'],
  activity: { retentionDays: 90 },
})
```

Generate and commit a migration for the `activity_entries` and `activity_scopes` tables in your app (see the repository
`AGENTS.md`).

Docs: [docs.frigear.dev/modules/platform/activity](https://docs.frigear.dev/modules/platform/activity).
