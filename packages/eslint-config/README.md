# @frigear-nu/eslint-config

The shared ESLint flat config of the frigear-nu packages, also usable in any simple Node or Nuxt module project. It
wraps [`@nuxt/eslint-config`](https://eslint.nuxt.com/packages/config) in standalone mode with the `tooling`,
`stylistic` and `typescript` features on, and ignores `dist`, `.nuxt`, `.output`, `.data`, `.example` and
`playground`.

It also turns on `no-undef` for a Nuxt module's app code (`src/runtime/**`, except `src/runtime/server/**`). A module
installed in a host app's `node_modules` gets no auto-imports in its app code, so it must import from `#imports`; a
missing import then fails the lint instead of failing at runtime.

## Quick Setup

```bash
pnpm add -D @frigear-nu/eslint-config eslint
```

```js
// eslint.config.mjs
export { default } from '@frigear-nu/eslint-config'
```

```json
{
  "scripts": {
    "lint": "eslint .",
    "lint:fix": "eslint . --fix"
  }
}
```

The default export is the flat config composer returned by `createConfigForNuxt`, so you can add your own rules:

```js
// eslint.config.mjs
import config from '@frigear-nu/eslint-config'

export default config.append({
  rules: { 'no-console': 'warn' },
})
```

A Nuxt app that uses [`@nuxt/eslint`](https://eslint.nuxt.com) should keep the config that module generates
(`withNuxt` from `./.nuxt/eslint.config.mjs`) instead.

The package ships plain ESM source with types and has no build step. `@nuxt/eslint-config` is a dependency; `eslint`
is a peer dependency.

Full documentation: <https://docs.frigear.dev/contribute/tooling/eslint-config>.
