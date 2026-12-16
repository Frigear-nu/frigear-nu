import { DOCS, type Migration } from '../upgrade/migrate.ts'

const PRELOAD_DOCS = `${DOCS}/modules/platform/module-kit/registries-and-menus#preload-providers`

/**
 * module-kit 1.3.13: bootstrap providers are preload providers, keyed by `area`, and the area's owner serves the route
 * (`servePreloadArea`) instead of Auth.
 */
export const moduleKitPreload: Migration = {
  id: 'module-kit-preload',
  package: '@frigear-nu/module-kit',
  since: '1.3.13',
  title: 'Bootstrap providers are preload providers',
  docs: PRELOAD_DOCS,
  rules: [
    {
      pattern: /\bregisterBootstrapProvider\b/g,
      replace: 'registerPreloadProvider',
      message: '`registerBootstrapProvider` is `registerPreloadProvider`: rename its `scope:` option to `area:`. The route no longer authenticates, so check the caller in the handler (`authorize(event, ...)`) unless every visitor may see the data.',
    },
    {
      pattern: /\bgetBootstrapProviders\b/g,
      replace: 'getPreloadProviders',
      message: '`getBootstrapProviders` is `getPreloadProviders` (providers carry `area`, not `scope`).',
    },
    {
      pattern: /\bdefineBootstrapRegistry\b/g,
      message: '`defineBootstrapRegistry` is gone: the module that owns an area calls `servePreloadArea(nuxt, { area })`, which mounts `GET /api/<area>/preload`.',
    },
    {
      pattern: /#bootstrap\/providers\b/g,
      replace: '#preload/providers',
      message: '`#bootstrap/providers` is `#preload/providers`.',
    },
  ],
}

/** ui 0.2.12: `loadBootstrap` is `loadPreload`, and it fetches the area's own route. */
export const uiPreload: Migration = {
  id: 'ui-preload',
  package: '@frigear-nu/ui',
  since: '0.2.12',
  title: 'loadBootstrap is loadPreload',
  docs: `${DOCS}/modules/interface/ui/composables#one-request-for-an-area-loadpreload`,
  rules: [
    {
      pattern: /\bloadBootstrap\b/g,
      replace: 'loadPreload',
      message: '`loadBootstrap(scope)` is `loadPreload(area)`. It fetches `GET /api/<area>/preload` (pass `url` when the area is served elsewhere), so the area needs `servePreloadArea`.',
    },
    { pattern: /\bresetBootstrap\b/g, replace: 'resetPreload', message: '`resetBootstrap` is `resetPreload`.' },
    { pattern: /\buseBootstrapState\b/g, replace: 'usePreloadState', message: '`useBootstrapState` is `usePreloadState`.' },
    { pattern: /\bBOOTSTRAP_TTL_MS\b/g, replace: 'PRELOAD_TTL_MS', message: '`BOOTSTRAP_TTL_MS` is `PRELOAD_TTL_MS`.' },
  ],
}

/** auth 0.6.9 no longer serves `/api/auth/bootstrap`: each area serves its own preload. */
export const authBootstrapRoute: Migration = {
  id: 'auth-bootstrap-route',
  package: '@frigear-nu/auth',
  since: '0.6.9',
  title: '/api/auth/bootstrap moved to the area owners',
  docs: PRELOAD_DOCS,
  rules: [
    {
      pattern: /\/api\/auth\/bootstrap\b|\bauthApi\.bootstrap\b/g,
      message: 'Auth no longer serves `/api/auth/bootstrap?scope=<scope>`: each area serves `GET /api/<area>/preload` (the account preload is `/api/account/preload`). Call `loadPreload(area)` instead of fetching it, or fetch the area\'s route.',
    },
  ],
}
