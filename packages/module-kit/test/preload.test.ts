import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Nuxt } from '@nuxt/schema'

const kit = vi.hoisted(() => ({
  addTemplate: vi.fn(),
  addServerTemplate: vi.fn(),
  addTypeTemplate: vi.fn(),
  addServerHandler: vi.fn(),
  createResolver: () => ({ resolve: (path: string) => `/kit/runtime/utils/${path}` }),
}))
vi.mock('@nuxt/kit', () => kit)

const { getPreloadAreas, getPreloadProviders, preloadHandlerTemplate, preloadProvidersTemplate, registerPreloadProvider, servePreloadArea } = await import('../src/runtime/utils/preload')

function fakeNuxt() {
  const hooks: Record<string, () => unknown> = {}
  const nuxt = {
    options: { rootDir: '/app', buildDir: '/app/.nuxt', alias: {} } as Record<string, unknown>,
    hook: (name: string, fn: () => unknown) => { hooks[name] = fn },
  }
  return { nuxt: nuxt as unknown as Nuxt, done: () => hooks['modules:done']!() }
}

beforeEach(() => vi.clearAllMocks())

describe('registerPreloadProvider', () => {
  it('collects providers in order and resolves relative handlers against rootDir', () => {
    const { nuxt } = fakeNuxt()
    registerPreloadProvider(nuxt, { area: 'account', key: 'events:tickets:mine', handler: '/pkg/events/my-tickets' })
    registerPreloadProvider(nuxt, { area: 'admin', key: 'stats', handler: './server/preload/stats' })
    registerPreloadProvider(nuxt, { area: 'account', key: 'subscriptions:me', handler: '/pkg/subscriptions/me' })

    expect(getPreloadProviders(nuxt, 'account').map(provider => provider.key)).toEqual(['events:tickets:mine', 'subscriptions:me'])
    expect(getPreloadProviders(nuxt, 'admin')).toEqual([{ area: 'admin', key: 'stats', handler: '/app/server/preload/stats' }])
    expect(getPreloadProviders(nuxt)).toHaveLength(3)
    expect(getPreloadProviders(nuxt, 'unknown')).toEqual([])
  })

  it('rejects a duplicate key within an area, but not across areas', () => {
    const { nuxt } = fakeNuxt()
    registerPreloadProvider(nuxt, { area: 'account', key: 'me', handler: '/a' })
    registerPreloadProvider(nuxt, { area: 'admin', key: 'me', handler: '/b' })
    expect(() => registerPreloadProvider(nuxt, { area: 'account', key: 'me', handler: '/c' })).toThrow(/already registered/)
  })

  it('rejects invalid names and a missing handler', () => {
    const { nuxt } = fakeNuxt()
    expect(() => registerPreloadProvider(nuxt, { area: 'account area', key: 'me', handler: '/a' })).toThrow(/invalid area/)
    expect(() => registerPreloadProvider(nuxt, { area: 'account', key: '', handler: '/a' })).toThrow(/invalid key/)
    expect(() => registerPreloadProvider(nuxt, { area: 'account', key: 'me', handler: '' })).toThrow(/no handler/)
  })
})

describe('preloadProvidersTemplate', () => {
  it('imports every handler and groups them by area', () => {
    const source = preloadProvidersTemplate([
      { area: 'account', key: 'a', handler: '/x/a.ts' },
      { area: 'admin', key: 'b', handler: '/x/b.ts' },
      { area: 'account', key: 'c', handler: '/x/c.ts' },
    ])
    expect(source).toContain('import provider0 from "/x/a.ts"')
    expect(source).toContain('import provider2 from "/x/c.ts"')
    expect(source).toContain('"account": [{ key: "a", handler: provider0 }, { key: "c", handler: provider2 }]')
    expect(source).toContain('"admin": [{ key: "b", handler: provider1 }]')
  })

  it('exports an empty registry without providers', () => {
    expect(preloadProvidersTemplate([])).toContain('export const providers = {\n}')
  })
})

describe('servePreloadArea', () => {
  it('mounts nothing in a client-only app, which has no server, and still lists the providers', () => {
    const { nuxt } = fakeNuxt()
    ;(nuxt.options as { modules?: string[] }).modules = ['@frigear-nu/mobile']
    registerPreloadProvider(nuxt, { area: 'dashboard', key: 'crew:me', handler: '/pkg/crew/my-crew' })
    servePreloadArea(nuxt, { area: 'dashboard' })
    expect(kit.addServerHandler).not.toHaveBeenCalled()
    expect(kit.addTemplate).not.toHaveBeenCalled()
    expect(getPreloadProviders(nuxt, 'dashboard')).toHaveLength(1)
  })

  it('mounts GET /api/<area>/preload and writes #preload/providers once every module registered', async () => {
    kit.addTemplate.mockImplementation((template: { filename: string }) => ({ ...template, dst: `/app/.nuxt/${template.filename}` }))
    const { nuxt, done } = fakeNuxt()
    expect(servePreloadArea(nuxt, { area: 'account' })).toEqual({ area: 'account', route: '/api/account/preload' })
    // Registered after the area is served, as a module set up later would.
    registerPreloadProvider(nuxt, { area: 'account', key: 'me', handler: '/x/me.ts' })

    expect(kit.addServerHandler).toHaveBeenCalledWith({ route: '/api/account/preload', method: 'get', handler: '/app/.nuxt/preload/account.get.mjs' })
    const handler = kit.addTemplate.mock.calls[0]![0] as { getContents: () => string }
    expect(handler.getContents()).toContain('export default createPreloadHandler("account", providers["account"] ?? [])')
    expect(kit.addServerTemplate).not.toHaveBeenCalled()

    await done()
    expect(kit.addServerTemplate).toHaveBeenCalledTimes(1)
    const { filename, getContents } = kit.addServerTemplate.mock.calls[0]![0] as { filename: string, getContents: () => string }
    expect(filename).toBe('#preload/providers')
    expect(getContents()).toContain('"account": [{ key: "me", handler: provider0 }]')
    expect(kit.addTypeTemplate).toHaveBeenCalledTimes(1)
  })

  it('is idempotent for the same route, defines the registry once, and rejects a second route', () => {
    kit.addTemplate.mockImplementation((template: { filename: string }) => ({ ...template, dst: `/app/.nuxt/${template.filename}` }))
    const { nuxt } = fakeNuxt()
    servePreloadArea(nuxt, { area: 'account' })
    servePreloadArea(nuxt, { area: 'account' })
    servePreloadArea(nuxt, { area: 'dashboard', route: '/api/dashboard/home/preload' })
    expect(kit.addServerHandler).toHaveBeenCalledTimes(2)
    expect(kit.addTypeTemplate).toHaveBeenCalledTimes(1)
    expect(getPreloadAreas(nuxt).map(area => area.route)).toEqual(['/api/account/preload', '/api/dashboard/home/preload'])
    expect(() => servePreloadArea(nuxt, { area: 'account', route: '/api/other' })).toThrow(/already served/)
    expect(() => servePreloadArea(nuxt, { area: 'Account Area' })).toThrow(/invalid area/)
  })
})

describe('preloadHandlerTemplate', () => {
  it('binds the shared handler to the area', () => {
    const source = preloadHandlerTemplate('account', '/kit/runtime/server/preload')
    expect(source).toContain('import { createPreloadHandler } from "/kit/runtime/server/preload"')
    expect(source).toContain('import { providers } from \'#preload/providers\'')
  })
})

describe('runPreloadProviders', () => {
  it('collects the providers that answer and leaves out refusals, failures and undefined', async () => {
    const { runPreloadProviders } = await import('../src/runtime/server/preload')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const event = {} as Parameters<typeof runPreloadProviders>[0]
    const data = await runPreloadProviders(event, 'account', [
      { key: 'shared', handler: async () => ['news'] },
      { key: 'mine', handler: () => ({ id: 1 }) },
      { key: 'refused', handler: async () => { throw Object.assign(new Error('Unauthorized'), { statusCode: 401 }) } },
      { key: 'broken', handler: async () => { throw new Error('boom') } },
      { key: 'nothing', handler: async () => undefined },
    ])
    expect(data).toEqual({ shared: ['news'], mine: { id: 1 } })
    expect(error).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })
})
