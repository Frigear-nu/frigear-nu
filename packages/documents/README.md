# @frigear-nu/documents

Files in nested folders, stored in NuxtHub Blob, with who may see each one decided by a grant list of
[`@frigear-nu/auth`](../auth): public, signed-in, a role, a team, an operation, a plan, whatever kinds the app has. A
folder or a file without a list of its own (`grants: null`) is the same as its folder, and a folder gates what is in it:
a document is visible only when it and every folder above it admit the reader. Hidden documents answer 404, the same as
missing ones.

- **Browse** (`/dashboard/documents`, an area of the signed-in hub of `@frigear-nu/dashboard`): the folders and files the
  person may see; folders open in place, files download.
- **Staff** (`/admin/documents`, with `@frigear-nu/admin`): upload, edit, move, replace and delete, and decide who can
  see each document with the grants editor ("Same as the folder" or a list of its own). `documents:manage`, granted to
  `admin`.
- **Downloads** are attachments typed by their bytes, never by what the browser claimed, with `nosniff`; only documents
  that are public the whole way down are cached publicly.

## Quick Setup

Requires `@nuxthub/core` with Blob (the module turns it on). `@frigear-nu/dashboard` (the browse page),
`@frigear-nu/admin` (the staff page) and `@frigear-nu/menu` (the menu entries) are optional; `@nuxt/ui` is needed for
the pages.

```ts
export default defineNuxtConfig({
  modules: ['@nuxthub/core', '@frigear-nu/dashboard', '@frigear-nu/admin', '@frigear-nu/documents'],
  documents: { settings: { maxFileBytes: 25 * 1024 * 1024 } },
})
```

Generate and commit a migration for the `documents` table in your app (see the repository `AGENTS.md`).

Docs: [docs.frigear.dev/modules/content/documents](https://docs.frigear.dev/modules/content/documents).
