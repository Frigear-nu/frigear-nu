import { keys } from '#account/preload'
import { defineNuxtRouteMiddleware, loadPreload } from '#imports'

// Runs on every account page (a route rule of the area), before the page's components set up, on the server and on
// each client navigation: one request loads what the modules registered for the `account` area and primes their
// `useCachedFetch` entries, so `useMyTickets()`, `useSubscription()`, ... render without a request of their own.
// A layout cannot do this: it sets up once and stays mounted while the visitor moves between account pages.
// Providers check the caller themselves, so a signed-out visitor still gets the area's shared keys.
export default defineNuxtRouteMiddleware(async () => {
  if (!keys.length) return
  await loadPreload('account')
})
