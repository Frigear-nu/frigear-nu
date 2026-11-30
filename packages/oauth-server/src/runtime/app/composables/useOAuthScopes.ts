import type { ComputedRef } from 'vue'
import type { AsyncData, NuxtError } from 'nuxt/app'
import type { AdminOAuthScopeDto, OAuthScopeInput } from '../../../types'
import { oauthServerApi } from '../../utils/api'
import { $fetch, computed, useFetch } from '#imports'

/** The `useFetch` key of the scopes admin list; `refreshNuxtData(OAUTH_SCOPES_KEY)` reloads it from anywhere. */
export const OAUTH_SCOPES_KEY = 'oauth-server:scopes'

/** The scopes admin endpoints as plain calls (no refresh). Every call needs the `oauth:manage` permission. */
export const oauthScopesApi = {
  create: (input: OAuthScopeInput) =>
    $fetch<AdminOAuthScopeDto>(oauthServerApi.admin.scopes, { method: 'POST', body: input }),
  update: (name: string, patch: Partial<Omit<OAuthScopeInput, 'name'>>) =>
    $fetch<AdminOAuthScopeDto>(oauthServerApi.admin.scope(name), { method: 'PATCH', body: patch }),
  /** 204: resolves with `null`. */
  remove: async (name: string): Promise<null> => {
    await $fetch(oauthServerApi.admin.scope(name), { method: 'DELETE' })
    return null
  },
}

type ScopesAsyncData = Awaited<AsyncData<AdminOAuthScopeDto[] | undefined, NuxtError | undefined>>

/** What `useOAuthScopes` returns (and resolves with when awaited). */
export interface OAuthScopesState {
  scopes: ComputedRef<AdminOAuthScopeDto[]>
  data: ScopesAsyncData['data']
  status: ScopesAsyncData['status']
  error: ScopesAsyncData['error']
  loading: ComputedRef<boolean>
  refresh: ScopesAsyncData['refresh']
}

/**
 * Every named scope for the admin: the read-only ones of config and modules (`managed`) and the database ones.
 * Awaitable: `await useOAuthScopes()` in a page renders the list on the server.
 */
export function useOAuthScopes(): OAuthScopesState & Promise<OAuthScopesState> {
  const fetched = useFetch<AdminOAuthScopeDto[]>(oauthServerApi.admin.scopes, { key: OAUTH_SCOPES_KEY })
  const { data, status, error, refresh } = fetched
  const scopes = computed(() => data.value ?? [])
  const loading = computed(() => status.value === 'pending' && !data.value)
  const api: OAuthScopesState = { scopes, data, status, error, loading, refresh }
  return Object.assign(fetched.then(() => api), api)
}
