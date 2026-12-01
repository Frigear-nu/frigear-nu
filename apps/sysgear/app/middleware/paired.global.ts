import { callbackPath } from '../../identity'

// An unpaired phone has one screen: Pair (and the sign-in callback of "Sign in as admin"). A paired phone skips it.
export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return
  const device = useDevice()
  await device.load()
  const open = to.path === '/pair' || to.path === callbackPath
  if (!device.paired.value && !open) return navigateTo('/pair', { replace: true })
  if (device.paired.value && to.path === '/pair' && !to.query.admin) return navigateTo('/', { replace: true })
})
