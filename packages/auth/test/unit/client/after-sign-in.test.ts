import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import { completeSignIn } from '../../../src/runtime/client/app/utils/after-sign-in'

// The app's real router, which is a dependency of Nuxt and not of this package.
const { createMemoryHistory, createRouter } = createRequire(createRequire(import.meta.url).resolve('nuxt/package.json'))('vue-router')

const page = { render: () => null }
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** An app whose start page is the sign-in page: signed in, it opens `/home`, whose page takes `loadMs` to load. */
async function setup({ loadMs = 0 } = {}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: page },
      { path: '/home', component: () => wait(loadMs).then(() => page) },
      { path: '/tickets', component: page },
    ],
  })
  await router.push('/')
  const navigate = vi.fn((path: string) => router.replace(path))
  const signIn = (options: { returnTo?: string, appNavigates?: boolean, closeMs?: number, afterLogin?: string }) => completeSignIn(router, {
    complete: async () => {
      if (options.appNavigates) void router.replace('/home')
      if (options.closeMs) await wait(options.closeMs)
      return { returnTo: options.returnTo ?? null } as never
    },
    navigate,
    afterLogin: options.afterLogin ?? '/',
  })
  return { router, navigate, signIn }
}

describe('completeSignIn', () => {
  it.each([0, 10])('keeps the page the app is opening when the browser closes meanwhile (after %i ms)', async (closeMs) => {
    const { router, navigate, signIn } = await setup({ loadMs: 40 })
    await signIn({ appNavigates: true, closeMs })
    await wait(60)
    expect(router.currentRoute.value.path).toBe('/home')
    expect(navigate).not.toHaveBeenCalled()
  })

  it('keeps the page the app already opened', async () => {
    const { router, signIn } = await setup()
    await signIn({ appNavigates: true, closeMs: 20 })
    expect(router.currentRoute.value.path).toBe('/home')
  })

  it('opens afterLogin when the app does not navigate', async () => {
    const { router, signIn } = await setup()
    await signIn({ afterLogin: '/home' })
    expect(router.currentRoute.value.path).toBe('/home')
  })

  it('opens the page the sign-in started from, whatever the app does', async () => {
    const { router, signIn } = await setup({ loadMs: 20 })
    await signIn({ appNavigates: true, returnTo: '/tickets' })
    await wait(40)
    expect(router.currentRoute.value.path).toBe('/tickets')
  })

  it('stops watching the router, also when the sign-in fails', async () => {
    const stop = vi.fn()
    const router = { beforeEach: () => stop }
    await expect(completeSignIn(router, { complete: () => Promise.reject(new Error('refused')), navigate: vi.fn(), afterLogin: '/' })).rejects.toThrow('refused')
    expect(stop).toHaveBeenCalledOnce()
  })
})
