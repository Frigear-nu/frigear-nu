# @frigear-nu/cli

Create Frigear projects from the starters, add apps and modules to a pnpm workspace, and install Frigear modules in a
Nuxt app.

```bash
pnpx @frigear-nu/cli --help
```

| Command | What it does |
| --- | --- |
| `init [dir] --platform <web\|mobile\|desktop\|web,mobile\|web,mobile,desktop>` | New project from a starter (or `-t <giget source>`), then `pnpm install` and `pnpm prepare:env`. |
| `platform add <platform> [name] [-t <template>] [--apps-dir auto\|<dir>]` | Adds an app of a platform (web, mobile, desktop or a project's own) and its root scripts; from the root or the apps folder. |
| `platform init <ios\|android\|apple-watch\|tauri\|...> [--app <name>]` | Sets up a native target in an app through its own tooling. |
| `platform list` | Platforms, templates, targets and the workspace's apps. |
| `app:create <name> --template <web\|web-standalone\|mobile\|desktop>` | `platform add <template> <name>`. |
| `module list [--search <text>] [--json]` | Published Frigear modules, ✔ for the ones the app has, and third-party packages with the `frigear-module` keyword in their own section. |
| `module info <module> [--json]` | Version, docs, the modules it pulls in, optional integrations and the install command. `users` or a full name such as `@acme/thing`. |
| `module add [module...] [--app <app>] [--all]` | `pnpm add` in the app and adds the modules to its `nuxt.config`; without names, a multi-select list of Frigear modules (`--all` adds third-party ones, marked). `add` is the same command. |
| `module create <name> [--scope @acme]` | Scaffolds a Nuxt module in `packages/<name>`. |
| `package:rename <package> <new-name> [--dir]` | Renames a workspace package in manifests, `pnpm-workspace.yaml`, imports and config. |
| `module folder <module> [--runtime]` | Turns `modules/foo.ts` into `modules/foo/index.ts`. |
| `module move <module> <destination> [--name <name>]` | Moves a local module or package folder and fixes relative paths. |

`addPlatform`, `initPlatform` and `definePlatform` are exported for use from code.

`module:create`, `module:folder` and `module:move` still work, with a deprecation warning.

The three refactoring commands take `--dry-run` to print the changes without writing them.

Starters are downloaded from `Frigear-nu/frigear-nu` with [giget](https://github.com/unjs/giget) (`--ref` picks a branch
or tag). While that repository is not public, set `GIGET_AUTH` to a GitHub token that can read it.

`pnpm create frigear-app` ([create-frigear-app](../create-frigear-app)) runs `init` of the latest CLI.

Full reference: [docs.frigear.dev/cli/overview](https://docs.frigear.dev/cli/overview).

## In this repository

`pnpm cli <command>` from the root runs `bin/cli.mjs`, which loads `src/cli.ts` through
[jiti](https://github.com/unjs/jiti), so there is no build step. The published package is built with unbuild into
`dist/` (`publishConfig.bin`).
