import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../..', import.meta.url))
const pkg = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'))
type Entry = { types?: string, import?: string, default?: string }

// What `nuxt-module-build` emits for a source file: `src/runtime/x.ts` becomes `dist/runtime/x.js` and `x.d.ts`.
const built = (source: string, kind: 'js' | 'types') => source
  .replace(/^\.\/src\/runtime\//, './dist/runtime/')
  .replace(/\.ts$/, kind === 'js' ? '.js' : '.d.ts')

describe('package exports', () => {
  const subpaths = Object.keys(pkg.exports).filter(key => key !== '.')

  it('publishes every subpath it exports in development', () => {
    expect(Object.keys(pkg.publishConfig.exports).sort()).toEqual(Object.keys(pkg.exports).sort())
    // Older TypeScript resolution reads `typesVersions`; the client mode's subpaths ship one.
    for (const subpath of ['./mode', './policies', './access', './grants', './client-core', './capacitor', './tauri', './client-types']) {
      expect(pkg.publishConfig.typesVersions['*']).toHaveProperty(subpath.slice(2))
    }
  })

  it.each(subpaths)('%s points at a source file and at what the builder emits from it', (subpath) => {
    const dev = pkg.exports[subpath] as Entry
    const published = pkg.publishConfig.exports[subpath] as Entry
    expect(existsSync(`${root}/${dev.types}`)).toBe(true)
    expect(published.types).toBe(built(dev.types!, 'types'))
    const typesVersion = pkg.publishConfig.typesVersions['*'][subpath.slice(2)]
    if (typesVersion) expect(typesVersion).toEqual([published.types])
    if (dev.import) {
      expect(published.import).toBe(built(dev.import, 'js'))
      expect(published.default).toBe(published.import)
    }
  })

  it('keeps `@frigear-nu/auth/mode` free of @nuxt/kit, so other modules can call it from `moduleDependencies`', async () => {
    const source = readFileSync(`${root}/src/runtime/mode.ts`, 'utf8') + readFileSync(`${root}/src/runtime/utils/redirect.ts`, 'utf8')
    expect(source).not.toMatch(/from '@nuxt\/kit'|from 'nuxt|from '#/)
    const mode = await import('../../src/runtime/mode')
    expect(Object.keys(mode).sort()).toEqual(['authModeHasServer', 'authModeSignsInAtIssuer', 'isSafeRedirect', 'resolveAuthMode'])
  })

  it('keeps `@frigear-nu/auth/policies` framework-free, so shared policies load in the client and on resource servers', async () => {
    const source = readFileSync(`${root}/src/runtime/policies.ts`, 'utf8') + readFileSync(`${root}/src/runtime/utils/permissions.ts`, 'utf8')
    expect(source).not.toMatch(/from '(@nuxt\/|nuxt|#|h3|vue)/)
    const policies = await import('../../src/runtime/policies')
    expect(Object.keys(policies).sort()).toEqual(['combinePolicies', 'defineSharedPolicy', 'hasPolicyRecord', 'runSharedPolicies'])
  })

  it('keeps `@frigear-nu/auth/access` framework-free, so `access.ts` and `roles.ts` load in nuxt.config, the client and tests', async () => {
    const source = ['access.ts', 'utils/access.ts', 'utils/permissions.ts', 'utils/seed-access.ts'].map(file => readFileSync(`${root}/src/runtime/${file}`, 'utf8')).join('\n')
    expect(source).not.toMatch(/from '(@nuxt\/|nuxt|#|h3|vue)/)
    const access = await import('../../src/runtime/access')
    expect(Object.keys(access).sort()).toEqual(['defineAccess', 'defineRoles', 'rolesGranting', 'seedAccess'])
  })

  it('keeps `@frigear-nu/auth/grants` framework-free, so grant kinds and request schemas load in the client and tests', async () => {
    const source = readFileSync(`${root}/src/runtime/grants.ts`, 'utf8') + readFileSync(`${root}/src/runtime/utils/grants.ts`, 'utf8')
    // `h3` only for types: `import type` is erased.
    expect(source.replace(/^import type .*$/gm, '')).not.toMatch(/from '(@nuxt\/|nuxt|#|h3|vue|@nuxthub)/)
    const grants = await import('../../src/runtime/grants')
    expect(Object.keys(grants)).toContain('defineGrantKind')
    expect(Object.keys(grants)).not.toContain('roleGrantSchema')
  })
})
