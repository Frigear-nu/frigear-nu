import { describe, expect, it, vi } from 'vitest'
import type { Nuxt } from '@nuxt/schema'
import { extendMenu } from '@frigear-nu/menu/utils'
import { adminSearchTemplate, extendAdminSearch, getAdminSearch, registerAdminSearch } from '../../src/runtime/utils/search'

// Menu's utils load its Vue runtime, which a unit test has no use for.
vi.mock('@frigear-nu/menu/utils', () => ({ extendMenu: vi.fn() }))

const fakeNuxt = () => ({ options: { rootDir: '/app' } }) as unknown as Nuxt

describe('registerAdminSearch', () => {
  it('keeps the files in registration order, resolving relative paths against the root, once each', () => {
    const nuxt = fakeNuxt()
    registerAdminSearch(nuxt, '/pkg/runtime/app/admin-search.ts')
    registerAdminSearch(nuxt, 'app/admin-search.ts')
    registerAdminSearch(nuxt, '/pkg/runtime/app/admin-search.ts')
    expect(getAdminSearch(nuxt)).toEqual(['/pkg/runtime/app/admin-search.ts', '/app/app/admin-search.ts'])
  })

  it('answers no files when none were registered', () => {
    expect(getAdminSearch(fakeNuxt())).toEqual([])
  })
})

describe('adminSearchTemplate', () => {
  it('imports every file and exports their default exports in order', () => {
    expect(adminSearchTemplate(['/a.ts', '/b.ts'])).toBe([
      'import source0 from "/a.ts"',
      'import source1 from "/b.ts"',
      'export const sources = [source0, source1]',
      '',
    ].join('\n'))
  })

  it('exports an empty list without files', () => {
    expect(adminSearchTemplate([])).toBe('export const sources = []\n')
  })
})

describe('extendAdminSearch', () => {
  it('adds entries to the Actions group of the admin.search menu by default', () => {
    const nuxt = fakeNuxt()
    extendAdminSearch(nuxt, { label: 'Import events', to: '/admin/events/import' })
    extendAdminSearch(nuxt, [{ label: 'Rebuild', to: '/admin/search' }], 'settings')
    expect(extendMenu).toHaveBeenNthCalledWith(1, nuxt, 'admin.search.actions', { label: 'Import events', to: '/admin/events/import' })
    expect(extendMenu).toHaveBeenNthCalledWith(2, nuxt, 'admin.search.settings', [{ label: 'Rebuild', to: '/admin/search' }])
  })
})
